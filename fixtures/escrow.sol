// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// A fixture with the exact shape Probe A looks for: the same parameter, guarded
/// on one value-moving path and not on the other.
contract Escrow {
    mapping(uint256 => address) public payerOf;
    mapping(uint256 => uint256) public amountOf;

    event Released(uint256 id, address to);
    event Refunded(uint256 id, address to);

    // guarded: the payer is checked before value leaves
    function release(uint256 id, address payer) external {
        require(msg.sender == payer, "not the payer");
        require(amountOf[id] > 0, "nothing to release");
        address to = payerOf[id];
        uint256 amount = amountOf[id];
        amountOf[id] = 0;
        payable(to).transfer(amount);
        emit Released(id, to);
    }

    // unguarded: same parameter, no check on it, and value still leaves
    function refund(uint256 id, address payer) external {
        address to = payerOf[id];
        uint256 amount = amountOf[id];
        amountOf[id] = 0;
        payable(payer).transfer(amount);
        emit Refunded(id, to);
    }

    // reads only, so a missing guard here is not a finding
    function preview(uint256 id, address payer) external view returns (uint256) {
        return amountOf[id];
    }

    function balanceOf(uint256 id, address payer) external view returns (uint256) {
        return amountOf[id];
    }
}
