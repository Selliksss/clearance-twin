//! Clearance Gate: an agent may only pay a counterparty that is still
//! accountable.
//!
//! Before forwarding a payment, the gate reads the counterparty's entry in the
//! CIS-8004 Agent Registry and refuses unless the entry exists and its status is
//! `Active`. The funds are forwarded to the account the registry records as that
//! agent's owner, so a payment can only ever reach a party with a live,
//! revocable registration.
//!
//! The consequence is the point of the contract: the moment the accountable
//! human revokes the agent, payments to it stop. There is no cached allow-list
//! that can go stale, and no way for the payer to name an account that is not
//! the registered one.
//!
//! Wire formats below are taken from the CIS-8004 specification, not inferred:
//!
//! ```text
//! AgentTokenId  ::= (8: Byte) (id: Byte^8)          -- the CIS-2 TokenIdU64 form
//! AgentStatus   ::= (0: Byte) Active | (1: Byte) Revoked
//! Optional<T>   ::= (0: Byte) | (1: Byte) (value)
//! agentOf       returns Option<AgentView>
//! ExternalKeyId ::= (namespace: String) (key_type: String) (public_key: Bytestring)
//! ```
//!
//! NOTE FOR THE NEXT READER: the registry's ABI renders an `AgentTokenId` as a
//! 16-character lowercase hex string, for example `0a00000000000000` for token
//! id 10. That is a *schema rendering*, not the wire form. The parameter sent on
//! chain is the `TokenIdU64` byte form. Do not "fix" this to a `String`: a string
//! parameter fails inside the host call with an error that does not name the
//! cause.

#![no_std]

use concordium_cis2::TokenIdU64;
use concordium_std::*;

// ---------------------------------------------------------------------------
// CIS-8004 wire types
// ---------------------------------------------------------------------------

/// Lifecycle status of a registered agent. One byte: `0` is Active, `1` is
/// Revoked.
#[derive(Serial, Deserial, SchemaType, Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u8)]
#[concordium(repr(u8))]
pub enum AgentStatus {
    Active = 0,
    Revoked = 1,
}

/// Identifier for a public key on an external chain.
#[derive(Serial, Deserial, SchemaType, Clone, PartialEq, Eq, Debug)]
pub struct ExternalKeyId {
    pub namespace: String,
    pub key_type: String,
    pub public_key: Vec<u8>,
}

/// Discriminates between supported external reference kinds. Only `Cis8` is
/// defined today.
#[derive(Serial, Deserial, SchemaType, Clone, PartialEq, Eq, Debug)]
#[repr(u8)]
#[concordium(repr(u8))]
pub enum ExternalRefKind {
    Cis8(ExternalKeyId) = 0,
}

/// A reference to an active entry in an external key registry.
#[derive(Serial, Deserial, SchemaType, Clone, PartialEq, Eq, Debug)]
pub struct ExternalReference {
    pub contract_address: ContractAddress,
    pub kind: ExternalRefKind,
}

/// The full observable record for a registered agent, as returned by `agentOf`.
#[derive(Serial, Deserial, SchemaType, Clone, PartialEq, Eq, Debug)]
pub struct AgentView {
    pub token_id: TokenIdU64,
    pub owner_account: AccountAddress,
    pub agent_uri: Option<String>,
    pub metadata_hash: Option<HashSha2256>,
    pub external_reference: Option<ExternalReference>,
    pub agent_wallet: Option<AccountAddress>,
    pub status: AgentStatus,
    pub registered_at: Timestamp,
    pub revoked_at: Option<Timestamp>,
    pub revocation_reason: Option<String>,
}

// ---------------------------------------------------------------------------
// The gate
// ---------------------------------------------------------------------------

/// State is just the address of the registry this gate consults.
type State = ContractAddress;

#[derive(Serial, Reject, SchemaType, Debug, PartialEq, Eq)]
pub enum GateError {
    /// The registry has no agent for that token id.
    AgentNotRegistered,
    /// The agent exists but is no longer accountable: its status is Revoked.
    AgentRevoked,
    /// The cross-contract read of the registry did not succeed.
    RegistryCallFailed,
    /// The transfer to the registered owner did not succeed.
    TransferFailed,
    /// The entrypoint parameter could not be parsed.
    ParameterParseError,
}

impl From<TransferError> for GateError {
    fn from(_: TransferError) -> Self {
        Self::TransferFailed
    }
}

impl From<ParseError> for GateError {
    fn from(_: ParseError) -> Self {
        Self::ParameterParseError
    }
}

/// Initialise with the address of the CIS-8004 Agent Registry to consult.
#[init(contract = "clearance-gate", parameter = "ContractAddress")]
fn init(ctx: &InitContext, _state_builder: &mut StateBuilder) -> InitResult<State> {
    let registry: ContractAddress = ctx.parameter_cursor().get()?;
    Ok(registry)
}

/// Pay a registered agent, but only if it is still accountable.
///
/// The parameter is the payee's registry token id. The attached amount is
/// forwarded to the owner account recorded in the registry, never to an account
/// named by the caller.
#[receive(
    contract = "clearance-gate",
    name = "pay",
    payable,
    parameter = "TokenIdU64",
    error = "GateError"
)]
fn pay(ctx: &ReceiveContext, host: &Host<State>, amount: Amount) -> Result<(), GateError> {
    let token_id: TokenIdU64 = ctx.parameter_cursor().get()?;

    // Ask the registry, on chain, for the payee's record.
    //
    // A read-only cross-contract call hands back the callee's raw response, if it
    // produced one. The registry's agentOf returns Option<AgentView>, so the
    // response is deserialized into exactly that.
    let response = host
        .invoke_contract_read_only(
            host.state(),
            &token_id,
            EntrypointName::new_unchecked("agentOf"),
            Amount::zero(),
        )
        .map_err(|_| GateError::RegistryCallFailed)?;

    let mut response = response.ok_or(GateError::AgentNotRegistered)?;
    let view: Option<AgentView> = response.get().map_err(|_| GateError::RegistryCallFailed)?;

    let agent = match view {
        Some(a) => a,
        None => return Err(GateError::AgentNotRegistered),
    };

    // The whole point: a revoked agent is not payable, even though it still
    // exists in the registry.
    if agent.status != AgentStatus::Active {
        return Err(GateError::AgentRevoked);
    }

    // Funds go to the accountable party recorded on chain, not to an address the
    // caller supplies.
    host.invoke_transfer(&agent.owner_account, amount)?;

    Ok(())
}

/// Report the registry this gate consults. Useful for the demo and for anyone
/// auditing which registry a deployed gate actually trusts.
#[receive(contract = "clearance-gate", name = "registry", return_value = "ContractAddress")]
fn registry(_ctx: &ReceiveContext, host: &Host<State>) -> ReceiveResult<ContractAddress> {
    Ok(*host.state())
}
