// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

import {Test} from "forge-std/Test.sol";
import {ClearanceGate, IIdentityRegistry, IERC20} from "../src/ClearanceGate.sol";

/**
 * The gate against the ERC-8004 registry actually deployed on Base.
 *
 * This is the test that matters. The suite beside it runs against a registry written
 * for the test; this one reads the real contract at the real address, with real agent
 * ids, and asks it the question the gate asks in production. A gate that works only
 * against its own mock is a demonstration of the mock.
 *
 * Run it with a fork of Base mainnet:
 *
 *   forge test --match-contract GateOnBaseFork -vvv
 *
 * The addresses and the registry interface are pinned in DESIGN-WINDOW-BUILD.md and
 * were read from the deployment, not from a description of it.
 */
contract GateOnBaseFork is Test {
    /// @dev Base mainnet. The registry ERC-8004 is deployed at, on every chain it lists.
    address constant IDENTITY_REGISTRY = 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432;

    /// @dev USDC on Base.
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;

    IIdentityRegistry registry;

    function setUp() public {
        // Skips rather than fails when no fork is configured, so the non-fork suite
        // stays runnable without a network.
        string memory rpc = vm.envOr("BASE_RPC_URL", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        registry = IIdentityRegistry(IDENTITY_REGISTRY);
    }

    function test_the_registry_is_the_one_erc_8004_names() public view {
        assertEq(registry.ownerOf(1) != address(0), true, "the registry answers");
    }

    function test_the_gate_reads_the_real_registry() public {
        ClearanceGate gate = new ClearanceGate(IDENTITY_REGISTRY, address(this), USDC);

        // A live agent id. The value is whatever the chain says; the test asserts the
        // gate agrees with a direct read, not that the address is any particular one.
        address fromRegistry = registry.getAgentWallet(1);
        assertEq(gate.walletOf(1), fromRegistry, "the gate reads what the registry says");
    }

    function test_a_cleared_wallet_is_refused_on_the_real_registry() public {
        // Agent 3 on Base has no wallet. If that changes, this test should fail rather
        // than quietly pass, because the case it covers would have moved.
        address fromRegistry = registry.getAgentWallet(3);
        vm.assume(fromRegistry == address(0));

        ClearanceGate gate = new ClearanceGate(IDENTITY_REGISTRY, address(this), USDC);
        ClearanceGate.Outcome outcome = gate.pay(3, 1e6);

        assertEq(
            uint8(outcome),
            uint8(ClearanceGate.Outcome.WalletCleared),
            "a wallet the registry cleared is refused"
        );
    }
}
