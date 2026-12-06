// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// The shape Probe G exists for, and the shapes it must not report.
///
/// G asks whether a caller can get between a check and its effect. The question has
/// two answers that look the same in a diff: a call out that hands control to a
/// parameter - which may be a trusted contract, and the ordering may be deliberate -
/// and a call out that hands control to **the caller itself**, which the source states
/// and which nothing about the deployment can make safe.
///
/// The second is a contradiction between two things this same file says. The first is
/// a lead.
contract Vault {
    mapping(address => uint256) public balances;
    uint256 public total;
    bool private locked;

    modifier nonReentrant() {
        require(!locked, "reentrant");
        locked = true;
        _;
        locked = false;
    }

    /// G reports this. `msg.sender.call` hands control to whoever is calling, and the
    /// balance it can read is only written afterwards, with no guard on the function.
    function withdraw(uint256 amount) external {
        require(balances[msg.sender] >= amount, "over balance");
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
        balances[msg.sender] -= amount;
        total -= amount;
    }

    /// G must not report this. Same ordering, but the guard makes the window closed.
    function withdrawGuarded(uint256 amount) external nonReentrant {
        require(balances[msg.sender] >= amount, "over balance");
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
        balances[msg.sender] -= amount;
    }

    /// G must not report this as a finding. The callee is a parameter, so it may be a
    /// trusted contract; the ordering is a lead and the row says so.
    function payOut(address to, uint256 amount) external {
        require(amount <= total, "over total");
        (bool ok, ) = payable(to).call{value: amount}("");
        require(ok, "send failed");
        total -= amount;
    }

    /// G must not report this. The state is settled before control leaves.
    function withdrawOrdered(uint256 amount) external {
        require(balances[msg.sender] >= amount, "over balance");
        balances[msg.sender] -= amount;
        total -= amount;
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
    }
}
