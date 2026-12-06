// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// The pre-0.5 spelling, which the probe could not see.
///
/// `msg.sender.call.value(x)()` puts a dot where the modern `msg.sender.call{value: x}("")`
/// puts a brace. Requiring `(` or `{` after the method name matched neither this form nor
/// The DAO's `refund`, so the probe stayed quiet on the two most famous instances of the
/// shape it exists for while reporting the fixed versions standing beside them in the same
/// file.
///
/// This is The DAO, which drained about $60M and split Ethereum. The vulnerable line is
/// the call; the state that the caller can read is only settled inside its success branch.
contract Refund {
    mapping(address => uint256) public balances;
    uint256 public totalSupply;

    function refund() external {
        if (msg.sender.call.value(balances[msg.sender])()) {
            totalSupply -= balances[msg.sender];
            balances[msg.sender] = 0;
        }
    }
}
