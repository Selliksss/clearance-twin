// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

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

    /// The guard is written after the value has already left.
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
}
