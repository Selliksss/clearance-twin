// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// The fixture has to build, because the live half deploys it. See lib/ECDSA.sol.
import "./lib/ECDSA.sol";

/// A fixture shaped like the real findings, not like a tutorial.
///
/// Two of the three defects Probe B and Probe E look for are here on purpose:
///   - `registerAgent` takes `human` and stores it, and `isHuman` reads it back
///     as a property of the account. (Voicescape B1.)
///   - `purchase` emits an event whose every field is a parameter, so the record
///     is written by the caller and can support no claim about either party.
///     (Voicescape B2, second half.)
/// The third, `settle`, is the shape that is *not* a finding: its event carries
/// the fee the contract itself computed.
contract AgentRegistry {
    struct Agent {
        address wallet;
        bool human;
        uint256 spent;
    }

    mapping(address => Agent) public agents;
    mapping(address => uint256) public limits;
    uint256 public constant MAX_LIMIT = 100_000 ether;
    uint256 public fees;

    event AgentRegistered(address indexed agent, bool human, string metadataURI);
    event PurchaseCompleted(address buyer, address seller, bytes32 listingRef, uint256 amount, uint256 fee);
    event Settled(address indexed buyer, address indexed seller, uint256 amount, uint256 fee);

    /// The caller says whether it is human, and the contract believes it.
    function registerAgent(bool human, string calldata metadataURI) external {
        agents[msg.sender] = Agent({wallet: msg.sender, human: human, spent: 0});
        emit AgentRegistered(msg.sender, human, metadataURI);
    }

    /// Reads back what the caller declared.
    function isHuman(address account) external view returns (bool) {
        return agents[account].human;
    }

    /// Every field of the event comes from the caller, including the fee.
    function purchase(address seller, bytes32 listingRef, uint256 amount, uint256 fee) external payable {
        require(msg.value == amount + fee, "underpaid");
        agents[msg.sender].spent += amount;
        emit PurchaseCompleted(msg.sender, seller, listingRef, amount, fee);
    }

    /// The shape that is fine: the fee is computed here, so the event carries
    /// something the caller did not write.
    function settle(address seller, uint256 amount) external payable {
        uint256 fee = (amount * 250) / 10000;
        require(msg.value == amount + fee, "underpaid");
        fees += fee;
        emit Settled(msg.sender, seller, amount, fee);
    }

    /// A read-only path with no guard. Probe A must not call this a finding.
    function previewFee(uint256 amount) external pure returns (uint256) {
        return (amount * 250) / 10000;
    }

    // ---------------------------------------------------------------------
    // The shapes Probe F looks for. Each is a check that exists in the source
    // and cannot do the job it appears to do.

    /// The condition is true for every input, so the guard never refuses.
    /// `amount` is unsigned: there is no value below zero to reject.
    function deposit(uint256 amount) external payable {
        require(amount >= 0, "amount must be positive");
        require(msg.value == amount, "underpaid");
        agents[msg.sender].spent += amount;
    }

    /// A guard below the transfer, which in Solidity is safe: a revert unwinds the
    /// transfer with it. Probe F reports this shape only off-chain, where a payment
    /// that has been sent cannot be unsent.
    function payout(address to, uint256 amount) external {
        payable(to).transfer(amount);
        require(amount <= agents[msg.sender].spent, "amount exceeds what you deposited");
    }

    /// The guard exists only where the operation has already failed.
    function trySettle(address seller, uint256 amount) external returns (bool) {
        try this.settle{value: amount}(seller, amount) {
            return true;
        } catch {
            require(amount > 0, "nothing to settle");
            return false;
        }
    }

    // ---------------------------------------------------------------------
    // The shapes Probes G, H and I look for.

    /// An external call before the state it depends on has been settled.
    ///
    /// The bound is what stops this being a hole rather than an ordering question: the
    /// function moved `amount` of a caller-named token to the caller with no limit on
    /// `amount`, and probe A reported that, correctly, before the bound was added.
    function claimReward(address token, uint256 amount) external {
        require(amount <= agents[msg.sender].spent, "amount exceeds what you deposited");
        (bool ok, ) = token.call(abi.encodeWithSignature("transfer(address,uint256)", msg.sender, amount));
        require(ok, "transfer failed");
        agents[msg.sender].spent += amount;
    }

    /// A guard written after the value it constrains is already committed.
    function raiseLimit(uint256 newLimit) external {
        limits[msg.sender] = newLimit;
        require(newLimit <= MAX_LIMIT, "limit above the ceiling");
    }

    /// A scale written into the source, which is correct for exactly one token.
    function toBaseUnits(uint256 amount) external pure returns (uint256) {
        return amount * 1e18;
    }

    /// A signature recovered with nothing binding it to one chain, once, or a
    /// deadline.
    function redeem(address to, uint256 amount, bytes calldata signature) external {
        bytes32 digest = keccak256(abi.encode(to, amount));
        address signer = ECDSA.recover(digest, signature);
        require(signer == agents[to].wallet, "bad signature");
        agents[to].spent += amount;
    }
}
