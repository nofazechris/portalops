// The sample contract from the Portaldot EVM documentation, Chapter 1 (quick start). Used here only as a test fixture.
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract Counter {
    uint256 public number;
    address public immutable owner;

    event NumberChanged(address indexed by, uint256 newValue);

    constructor(uint256 initial) {
        owner = msg.sender;
        number = initial;
    }

    function increment() external {
        number += 1;
        emit NumberChanged(msg.sender, number);
    }

    function setNumber(uint256 n) external {
        number = n;
        emit NumberChanged(msg.sender, n);
    }
}
