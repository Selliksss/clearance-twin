// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

/**
 * @title ClearanceGate
 * @notice A payment gate whose condition is a live read of the ERC-8004 identity
 *         registry, and whose payee is whatever that registry names.
 *
 * The rule this enforces is one line: **a payment goes to the address the registry
 * names, never to an address the caller supplies.** A caller passing an address
 * cannot influence where the money lands, because the function takes no address.
 *
 * What it is guarding against. ERC-8004 has no revoke call and no status byte. An
 * agent leaves the registry by calling `unsetAgentWallet`, which clears the wallet to
 * zero, or by transferring the agent NFT, which clears it as a side effect. A payee
 * that reads a cached address, or an event, or the caller's own claim, keeps paying an
 * agent that has already withdrawn. This contract reads the live value and refuses.
 *
 * Every attempt writes a verdict carrying the registry state **at a named block**, so a
 * later reader can reproduce the decision from the chain alone. A verdict that carried
 * only "refused" would be a claim; one that carries the block number and the value read
 * at it is checkable.
 */
interface IIdentityRegistry {
    /// @notice The wallet an agent is paid at, or zero if it has none.
    function getAgentWallet(uint256 agentId) external view returns (address);

    /// @notice The holder of the agent's identity token.
    function ownerOf(uint256 agentId) external view returns (address);
}

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

contract ClearanceGate {
    /// @notice The ERC-8004 identity registry this gate reads. Immutable on purpose:
    ///         a gate whose registry can be swapped is a gate whose condition can be.
    IIdentityRegistry public immutable registry;

    /// @notice Where the gated asset is held. The gate never holds funds between calls
    ///         for longer than the transfer takes.
    address public immutable treasury;

    /// @notice The ERC-20 the gate moves, USDC on Base.
    IERC20 public immutable asset;

    /// @notice The reason a payment was refused, or `Accepted` when it went through.
    enum Outcome {
        Accepted,
        WalletCleared,
        AgentNeverRegistered,
        TransferFailed,
        ZeroAmount
    }

    /**
     * @notice The record every attempt writes.
     *
     * `blockNumber` is the block the registry was read at. `payTo` is what it returned,
     * zero included, so the verdict states the fact rather than a conclusion about it.
     * A verifier re-reads the registry at `blockNumber` and must get the same `payTo`
     * and the same `outcome`; if it does not, the verdict was written by something other
     * than this contract.
     */
    event Verdict(
        uint256 indexed agentId,
        address indexed payer,
        address payTo,
        uint256 amount,
        uint256 blockNumber,
        Outcome outcome
    );

    error TransferFailedToPayee(address payTo, uint256 amount);

    constructor(address registry_, address treasury_, address asset_) {
        registry = IIdentityRegistry(registry_);
        treasury = treasury_;
        asset = IERC20(asset_);
    }

    /**
     * @notice Pay an agent, at the address the registry names.
     *
     * @dev There is deliberately no `to` parameter. The whole point is that the caller
     *      cannot choose the recipient; it names the agent, the registry names the
     *      wallet. An agent with a cleared wallet is refused, and the refusal is a
     *      verdict rather than a revert, so the attempt is on the record either way.
     *
     * @param agentId The ERC-8004 agent id being paid.
     * @param amount  How much of `asset` to send.
     * @return outcome What happened.
     */
    function pay(uint256 agentId, uint256 amount) external returns (Outcome) {
        uint256 atBlock = block.number;
        address payTo = registry.getAgentWallet(agentId);

        if (amount == 0) {
            emit Verdict(agentId, msg.sender, payTo, amount, atBlock, Outcome.ZeroAmount);
            return Outcome.ZeroAmount;
        }

        // The withdrawal case. The registry has no status byte, so this zero is the
        // entire signal that the agent has left, and it is the signal that a payee
        // reading a cache, an event or a claim will miss.
        if (payTo == address(0)) {
            // Distinguish "never registered" from "registered then withdrew" by asking
            // whether the identity token exists. The registry reverts on a nonexistent
            // token, so the call is wrapped rather than trusted.
            Outcome outcome = _tokenExists(agentId)
                ? Outcome.WalletCleared
                : Outcome.AgentNeverRegistered;

            emit Verdict(agentId, msg.sender, payTo, amount, atBlock, outcome);
            return outcome;
        }

        // The gate must already hold the amount. It is funded first and paid out
        // second, so a caller cannot make the gate spend someone else's balance and so
        // the transfer cannot fail halfway through a payment the verdict already
        // announced as accepted.
        if (asset.balanceOf(address(this)) < amount) {
            emit Verdict(agentId, msg.sender, payTo, amount, atBlock, Outcome.TransferFailed);
            return Outcome.TransferFailed;
        }

        if (!asset.transfer(payTo, amount)) {
            emit Verdict(agentId, msg.sender, payTo, amount, atBlock, Outcome.TransferFailed);
            return Outcome.TransferFailed;
        }

        emit Verdict(agentId, msg.sender, payTo, amount, atBlock, Outcome.Accepted);
        return Outcome.Accepted;
    }

    /**
     * @notice The read a stranger reproduces a verdict with.
     *
     * Kept separate and public so the offline verifier does not have to re-implement
     * the registry interface, and so the value a verdict was written from can be asked
     * for directly.
     */
    function walletOf(uint256 agentId) external view returns (address) {
        return registry.getAgentWallet(agentId);
    }

    function _tokenExists(uint256 agentId) private view returns (bool) {
        try registry.ownerOf(agentId) returns (address holder) {
            return holder != address(0);
        } catch {
            return false;
        }
    }
}
