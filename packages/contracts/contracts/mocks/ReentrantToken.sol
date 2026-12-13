// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface IEscrow {
    function claimRefund(bytes32 id) external;
}

/// @notice TEST ONLY. Token that tries to re-enter the escrow during transfers.
contract ReentrantToken is ERC20 {
    IEscrow public target;
    bytes32 public projectId;
    bool public attack;

    constructor() ERC20("Reentrant", "RE") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function arm(IEscrow t, bytes32 id) external {
        target = t;
        projectId = id;
        attack = true;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (attack && from == address(target)) {
            attack = false;
            target.claimRefund(projectId);
        }
    }
}
