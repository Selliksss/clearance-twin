// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// The wrong-constructor-name bug, and what it looks like to a probe that reads a check.
///
/// Before Solidity 0.5 a constructor was a function named after its contract. Spelling the
/// name differently turns the constructor into an ordinary public function - and if it is
/// the one that sets the owner, then whoever calls it takes the contract.
///
/// The contract here is `Missing` and the function is `IamMissing`, so it is not a
/// constructor. K reports it: `owner` is read in a check in `withdraw`, and `IamMissing`
/// writes it for any caller. That is the whole defect, and it needs no deployment to see.
contract Missing {
    address private owner;

    modifier onlyowner {
        require(msg.sender == owner, "not the owner");
        _;
    }

    /// Not a constructor, despite the name. Anyone who calls it owns the contract.
    function IamMissing() public {
        owner = msg.sender;
    }

    function withdraw() public onlyowner {
        payable(msg.sender).transfer(address(this).balance);
    }
}
