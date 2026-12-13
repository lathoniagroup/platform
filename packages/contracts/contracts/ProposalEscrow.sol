// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title ProposalEscrow
/// @notice Locks funds for a shareholder-approved infrastructure proposal and releases them milestone
///         by milestone, only after every required role has attested and only to the beneficiary.
///         Funds never pass through the company treasury while locked.
/// @dev PROTOTYPE — local / testnet only. It holds a payment token (e.g. a test stablecoin); it does
///      NOT issue shares or any token representing equity. Any real use needs securities, KYC/AML and
///      legal review, an external audit, and role holders behind multisigs.
contract ProposalEscrow is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Records approved proposals (after the shareholder vote) and confirms operational readiness.
    bytes32 public constant GOVERNOR_ROLE = keccak256("GOVERNOR_ROLE");
    /// @notice Releases milestone funds.
    bytes32 public constant TREASURER_ROLE = keccak256("TREASURER_ROLE");
    /// @notice Can pause the contract and cancel proposals in an emergency.
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    enum Status {
        None,
        Funding,
        Locked,
        Executing,
        Completed,
        Cancelled
    }

    struct Project {
        address proposer;
        address beneficiary;
        uint256 target;
        uint256 deposited;
        uint256 released;
        uint256 nextMilestone;
        address readinessConfirmer;
        Status status;
    }

    struct Milestone {
        uint256 amount;
        bytes32[] requiredRoles;
        bool released;
    }

    IERC20 public immutable asset;

    mapping(bytes32 id => Project) private _projects;
    mapping(bytes32 id => Milestone[]) private _milestones;
    mapping(bytes32 id => mapping(address backer => uint256)) public contributionOf;
    mapping(bytes32 id => mapping(uint256 idx => mapping(bytes32 role => address))) public attestorOf;
    mapping(bytes32 id => mapping(uint256 idx => mapping(address who => bool))) public hasAttested;

    event ProjectCreated(bytes32 indexed id, address indexed proposer, address beneficiary, uint256 target);
    event Deposited(bytes32 indexed id, address indexed backer, uint256 amount, uint256 total);
    event FundsLocked(bytes32 indexed id, uint256 amount);
    event ReadinessConfirmed(bytes32 indexed id, address indexed by);
    event Attested(bytes32 indexed id, uint256 indexed milestone, bytes32 indexed role, address by, bytes32 evidenceHash);
    event MilestoneReleased(bytes32 indexed id, uint256 indexed milestone, uint256 amount, address indexed by);
    event Completed(bytes32 indexed id);
    event Cancelled(bytes32 indexed id, address indexed by, string reason);
    event Refunded(bytes32 indexed id, address indexed backer, uint256 amount);

    error ProjectExists();
    error UnknownProject();
    error InvalidInput();
    error WrongStatus(Status actual);
    error OverTarget();
    error ProposerConflict();
    error MilestoneOutOfOrder(uint256 expected);
    error RoleNotRequired(bytes32 role);
    error MissingRole(bytes32 role);
    error AlreadyAttested();
    error AttestationsMissing(bytes32 role);
    error SeparationOfDuties();
    error NothingToRefund();
    error NotAuthorized();

    constructor(IERC20 asset_, address admin) {
        if (address(asset_) == address(0) || admin == address(0)) revert InvalidInput();
        asset = asset_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // ------------------------------------------------------------------ views

    function project(bytes32 id) external view returns (Project memory) {
        return _projects[id];
    }

    function milestoneCount(bytes32 id) external view returns (uint256) {
        return _milestones[id].length;
    }

    function milestone(bytes32 id, uint256 idx) external view returns (Milestone memory) {
        return _milestones[id][idx];
    }

    // ------------------------------------------------------------------ lifecycle

    /// @notice Register a proposal approved by the shareholder vote.
    function createProject(
        bytes32 id,
        address proposer,
        address beneficiary,
        uint256[] calldata amounts,
        bytes32[][] calldata requiredRoles
    ) external onlyRole(GOVERNOR_ROLE) whenNotPaused {
        if (_projects[id].status != Status.None) revert ProjectExists();
        if (
            proposer == address(0) || beneficiary == address(0) || amounts.length == 0
                || amounts.length != requiredRoles.length || amounts.length > 20
        ) revert InvalidInput();
        if (msg.sender == proposer) revert ProposerConflict();
        uint256 target;
        for (uint256 i = 0; i < amounts.length; ++i) {
            if (amounts[i] == 0 || requiredRoles[i].length == 0) revert InvalidInput();
            target += amounts[i];
            Milestone storage m = _milestones[id].push();
            m.amount = amounts[i];
            m.requiredRoles = requiredRoles[i];
        }
        _projects[id] = Project({
            proposer: proposer,
            beneficiary: beneficiary,
            target: target,
            deposited: 0,
            released: 0,
            nextMilestone: 0,
            readinessConfirmer: address(0),
            status: Status.Funding
        });
        emit ProjectCreated(id, proposer, beneficiary, target);
    }

    /// @notice Lock funds for a project. Funds stay in this contract until milestones are released.
    function deposit(bytes32 id, uint256 amount) external nonReentrant whenNotPaused {
        Project storage p = _projects[id];
        if (p.status != Status.Funding) revert WrongStatus(p.status);
        if (amount == 0) revert InvalidInput();
        if (p.deposited + amount > p.target) revert OverTarget();
        p.deposited += amount;
        contributionOf[id][msg.sender] += amount;
        asset.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(id, msg.sender, amount, p.deposited);
        if (p.deposited == p.target) {
            p.status = Status.Locked;
            emit FundsLocked(id, p.target);
        }
    }

    /// @notice Confirm the complete execution management is in place. Only then can money move.
    function confirmReadiness(bytes32 id) external onlyRole(GOVERNOR_ROLE) whenNotPaused {
        Project storage p = _projects[id];
        if (p.status != Status.Locked) revert WrongStatus(p.status);
        if (msg.sender == p.proposer) revert ProposerConflict();
        p.status = Status.Executing;
        p.readinessConfirmer = msg.sender;
        emit ReadinessConfirmed(id, msg.sender);
    }

    /// @notice Attest the current milestone under one of its required roles.
    function attest(bytes32 id, uint256 idx, bytes32 role, bytes32 evidenceHash) external whenNotPaused {
        Project storage p = _projects[id];
        if (p.status != Status.Executing) revert WrongStatus(p.status);
        if (idx != p.nextMilestone) revert MilestoneOutOfOrder(p.nextMilestone);
        if (msg.sender == p.proposer) revert ProposerConflict();
        if (!hasRole(role, msg.sender)) revert MissingRole(role);
        if (!_isRequired(_milestones[id][idx].requiredRoles, role)) revert RoleNotRequired(role);
        if (attestorOf[id][idx][role] != address(0) || hasAttested[id][idx][msg.sender]) revert AlreadyAttested();
        attestorOf[id][idx][role] = msg.sender;
        hasAttested[id][idx][msg.sender] = true;
        emit Attested(id, idx, role, msg.sender, evidenceHash);
    }

    /// @notice Release the current milestone to the beneficiary once every required role attested.
    function releaseMilestone(bytes32 id, uint256 idx) external onlyRole(TREASURER_ROLE) nonReentrant whenNotPaused {
        Project storage p = _projects[id];
        if (p.status != Status.Executing) revert WrongStatus(p.status);
        if (idx != p.nextMilestone) revert MilestoneOutOfOrder(p.nextMilestone);
        if (msg.sender == p.proposer || msg.sender == p.readinessConfirmer || hasAttested[id][idx][msg.sender]) {
            revert SeparationOfDuties();
        }
        Milestone storage m = _milestones[id][idx];
        for (uint256 i = 0; i < m.requiredRoles.length; ++i) {
            if (attestorOf[id][idx][m.requiredRoles[i]] == address(0)) revert AttestationsMissing(m.requiredRoles[i]);
        }
        m.released = true;
        p.released += m.amount;
        p.nextMilestone = idx + 1;
        bool done = p.nextMilestone == _milestones[id].length;
        if (done) p.status = Status.Completed;
        asset.safeTransfer(p.beneficiary, m.amount);
        emit MilestoneReleased(id, idx, m.amount, msg.sender);
        if (done) emit Completed(id);
    }

    /// @notice Cancel a project; unreleased funds become refundable to backers pro rata.
    function cancel(bytes32 id, string calldata reason) external {
        if (!hasRole(GOVERNOR_ROLE, msg.sender) && !hasRole(GUARDIAN_ROLE, msg.sender)) revert NotAuthorized();
        Project storage p = _projects[id];
        if (p.status != Status.Funding && p.status != Status.Locked && p.status != Status.Executing) {
            revert WrongStatus(p.status);
        }
        p.status = Status.Cancelled;
        emit Cancelled(id, msg.sender, reason);
    }

    /// @notice Backers reclaim their share of whatever was not released.
    function claimRefund(bytes32 id) external nonReentrant {
        Project storage p = _projects[id];
        if (p.status != Status.Cancelled) revert WrongStatus(p.status);
        uint256 contribution = contributionOf[id][msg.sender];
        if (contribution == 0) revert NothingToRefund();
        uint256 amount = (contribution * (p.deposited - p.released)) / p.deposited;
        contributionOf[id][msg.sender] = 0;
        if (amount > 0) asset.safeTransfer(msg.sender, amount);
        emit Refunded(id, msg.sender, amount);
    }

    function pause() external onlyRole(GUARDIAN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(GUARDIAN_ROLE) {
        _unpause();
    }

    function _isRequired(bytes32[] storage roles, bytes32 role) private view returns (bool) {
        for (uint256 i = 0; i < roles.length; ++i) {
            if (roles[i] == role) return true;
        }
        return false;
    }
}
