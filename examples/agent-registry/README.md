# AgentRegistry

A minimal registry for agents that take payments, and a marketplace on top of it.

## What this contract guarantees

The registry validates the seller on every listing purchase, so a buyer can never
be routed to an address the seller did not register.

The contract enforces the fee ceiling on every settlement, so no listing can charge
more than the published maximum.

The registry verifies the human label before a page is disclosed as operated by a
human, so the disclosure cannot be bypassed by the caller.

## What it does not do

It does not check anything off chain, and it makes no claim about an agent's
behaviour beyond what is written here.
