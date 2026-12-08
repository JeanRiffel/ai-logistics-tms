// Test double of the preflight probe: every tool present, logged in and connected.
export const healthy = (command, args = []) => {
  if (args[0] === 'auth') return '{"loggedIn":true}';
  if (args[0] === 'mcp') return 'claude.ai Trello: https://mcp.trello.com/v1 - ✔ Connected';
  return '1.0.0';
};
