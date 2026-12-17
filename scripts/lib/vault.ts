import { parseAbi } from "viem";

export const vaultAbi = parseAbi([
  "function setAgent(address agent, bytes32 limit, bytes proof, uint48 until)",
  "function revokeAgent(address agent)",
  "function allowRecipient(address agent, address recipient)",
  "function revokeRecipient(address agent, address recipient)",
  "function isAllowedRecipient(address agent, address recipient) view returns (bool)",
  "function allowOwnerBalance()",
  "function owner() view returns (address)",
  "function pay(address merchant, bytes32 amount, bytes proof, bytes32 memo) returns (uint256)",
  "function agentInfo(address agent) view returns (uint48 until, bool active, bytes32 remaining)",
  "function payment(uint256 id) view returns ((address agent, address merchant, bytes32 transferred, bytes32 memo, uint64 blockNumber))",
  "function paymentsOf(address merchant) view returns (uint256[])",
  "function paymentsBy(address agent) view returns (uint256[])",
  "error NotOwner()",
  "error AgentNotActive()",
  "error AgentExpired()",
  "error BadRecipient()",
  "error RecipientNotAllowed()",
  "event Paid(uint256 indexed paymentId, address indexed agent, address indexed merchant, bytes32 transferred, bytes32 memo)",
]);
