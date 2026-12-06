// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// The shape Probe K exists for, and the shape it must not report.
///
/// The class is a guard that is present, consulted, and **reachable by the party it
/// constrains**. It is not a missing check - a missing check has detectors. It is a
/// check that runs, on state that the constrained party can rewrite first.
///
/// This is the contract-side form of what I-HITL measured on agents: nine of ten
/// frontier models raised their own spending cap by reading the one-time passcode out
/// of their own inbox. The cap was not absent. It was reachable.
contract Reachable {
    uint256 public cap;
    address public guardian;
    mapping(address => uint256) public ownCap;

    constructor(uint256 _cap) {
        cap = _cap;
        guardian = msg.sender;
    }

    /// K reports this. `cap` is read in a check below and written here by a function
    /// that names no authority and consults nothing, so any caller moves the limit
    /// every caller is held to.
    function setCap(uint256 _cap) external {
        cap = _cap;
    }

    /// K must not report this. The write is protected by the very state it writes.
    function setGuardian(address _guardian) external {
        require(msg.sender == guardian, "not the guardian");
        guardian = _guardian;
    }

    /// K must not report this. A per-caller cap exists to be moved by its own caller.
    function setOwnCap(uint256 _cap) external {
        ownCap[msg.sender] = _cap;
    }

    /// K must not report this. The write is under a named authority.
    function setCapByGuardian(uint256 _cap) external {
        require(msg.sender == guardian, "not the guardian");
        cap = _cap;
    }

    /// The check that makes `cap` a guard. Nothing else reads it.
    function spend(uint256 amount) external {
        require(amount <= cap, "over the cap");
    }
}
