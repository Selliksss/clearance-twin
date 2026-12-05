// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

import {Test, Vm} from "forge-std/Test.sol";
import {ClearanceGate, IIdentityRegistry, IERC20} from "../src/ClearanceGate.sol";

/**
 * The gate, against a registry whose behaviour the test controls.
 *
 * These cover the branches. The fork test beside this one is the part that matters:
 * it runs the same contract against the registry actually deployed on Base.
 */
contract GateTest is Test {
    ClearanceGate gate;
    MockRegistry registry;
    MockToken token;

    address treasury = makeAddr("treasury");
    address agent1Wallet = makeAddr("agent1Wallet");
    address agent2Wallet = makeAddr("agent2Wallet");

    uint256 constant AGENT_WITH_WALLET = 1;
    uint256 constant AGENT_CLEARED = 2;
    uint256 constant AGENT_NEVER = 3;

    function setUp() public {
        registry = new MockRegistry();
        token = new MockToken();
        gate = new ClearanceGate(address(registry), treasury, address(token));

        registry.set(AGENT_WITH_WALLET, agent1Wallet, makeAddr("owner"));
        // registered, then withdrew: the token exists, the wallet is zero
        registry.set(AGENT_CLEARED, address(0), makeAddr("owner"));
        // AGENT_NEVER is absent entirely, so ownerOf reverts

        token.mint(address(gate), 1_000e6);
    }

    function test_pays_the_address_the_registry_names() public {
        ClearanceGate.Outcome outcome = gate.pay(AGENT_WITH_WALLET, 10e6);

        assertEq(uint8(outcome), uint8(ClearanceGate.Outcome.Accepted));
        assertEq(token.balanceOf(agent1Wallet), 10e6, "the registry-named address was paid");
    }

    function test_refuses_when_the_wallet_is_cleared() public {
        ClearanceGate.Outcome outcome = gate.pay(AGENT_CLEARED, 10e6);

        assertEq(uint8(outcome), uint8(ClearanceGate.Outcome.WalletCleared));
        assertEq(token.balanceOf(address(gate)), 1_000e6, "nothing left the gate");
    }

    function test_refuses_an_agent_that_was_never_registered() public {
        ClearanceGate.Outcome outcome = gate.pay(AGENT_NEVER, 10e6);

        assertEq(uint8(outcome), uint8(ClearanceGate.Outcome.AgentNeverRegistered));
        assertEq(token.balanceOf(address(gate)), 1_000e6, "nothing left the gate");
    }

    function test_a_caller_cannot_choose_the_payee() public {
        // The only way to influence where money lands is the agent id, and the registry
        // resolves it. There is no address parameter to pass.
        address attacker = makeAddr("attacker");
        gate.pay(AGENT_WITH_WALLET, 10e6);

        assertEq(token.balanceOf(attacker), 0, "the caller got nothing");
        assertEq(token.balanceOf(agent1Wallet), 10e6, "the registry-named address got it");
    }

    function test_the_verdict_names_the_block_the_registry_was_read_at() public {
        vm.roll(21_000_000);

        vm.recordLogs();
        gate.pay(AGENT_WITH_WALLET, 10e6);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        // topic0 = signature, topic1 = agentId, topic2 = payer; data = the rest
        bool found;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].topics[0] == keccak256("Verdict(uint256,address,address,uint256,uint256,uint8)")) {
                found = true;
                (address payTo, uint256 amount, uint256 blockNumber, uint8 outcome) =
                    abi.decode(logs[i].data, (address, uint256, uint256, uint8));
                assertEq(payTo, agent1Wallet, "payTo");
                assertEq(amount, 10e6, "amount");
                assertEq(blockNumber, 21_000_000, "the block is named");
                assertEq(outcome, uint8(ClearanceGate.Outcome.Accepted), "outcome");
            }
        }
        assertTrue(found, "a verdict was written");
    }

    function test_a_refusal_is_a_verdict_not_a_revert() public {
        // A revert would leave no record. The point is that the attempt is on the chain
        // either way, so a later reader can count refusals.
        vm.recordLogs();
        gate.pay(AGENT_CLEARED, 10e6);

        assertGt(vm.getRecordedLogs().length, 0, "the refusal was written down");
    }

    function test_refuses_a_zero_amount_rather_than_paying_nothing() public {
        ClearanceGate.Outcome outcome = gate.pay(AGENT_WITH_WALLET, 0);
        assertEq(uint8(outcome), uint8(ClearanceGate.Outcome.ZeroAmount));
    }

    function test_walletOf_is_the_read_a_verifier_reproduces_with() public {
        assertEq(gate.walletOf(AGENT_WITH_WALLET), agent1Wallet);
        assertEq(gate.walletOf(AGENT_CLEARED), address(0));
    }

    function test_refuses_when_the_gate_is_not_funded() public {
        MockToken empty = new MockToken();
        ClearanceGate bare = new ClearanceGate(address(registry), treasury, address(empty));

        ClearanceGate.Outcome outcome = bare.pay(AGENT_WITH_WALLET, 10e6);
        assertEq(uint8(outcome), uint8(ClearanceGate.Outcome.TransferFailed));
    }
}

contract MockRegistry is IIdentityRegistry {
    mapping(uint256 => address) private wallets;
    mapping(uint256 => address) private owners;

    function set(uint256 agentId, address wallet, address holder) external {
        wallets[agentId] = wallet;
        owners[agentId] = holder;
    }

    function getAgentWallet(uint256 agentId) external view returns (address) {
        return wallets[agentId];
    }

    function ownerOf(uint256 agentId) external view returns (address) {
        address holder = owners[agentId];
        require(holder != address(0), "nonexistent token");
        return holder;
    }
}

contract MockToken is IERC20 {
    mapping(address => uint256) public balanceOf;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        if (balanceOf[msg.sender] < amount) return false;
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}
