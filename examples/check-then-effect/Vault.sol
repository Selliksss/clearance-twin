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
    ///
    /// The recipient check is not decoration. Without it this function sent `amount` to
    /// any address the caller named, with `amount` supplied by the caller and bounded
    /// only by the contract's balance - and probe A reported exactly that, correctly,
    /// before it was added. An ownership construct would have closed it too, and would
    /// also have made J report every other writer here as a function that ignores an
    /// authority the contract establishes.
    function payOut(address to, uint256 amount) external {
        require(to == msg.sender, "only to yourself");
        // Bounded by what the caller is owed, not by the contract's whole balance.
        // Bounded by `total` it let any caller take everything to themselves, and probe A
        // said so - "amount is guarded in withdraw and unguarded in payOut" - on a
        // function whose only limit was the size of the vault.
        require(amount <= balances[msg.sender], "over your balance");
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
