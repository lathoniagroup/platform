// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice TEST ONLY. A freely mintable payment token for local tests. Not equity, not a real stablecoin.
contract TestStablecoin is ERC20 {
    constructor() ERC20("Test Euro (no value)", "tEUR") {}

    function decimals() public pure override returns (uint8) {
        return 2;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
