// What a session started by the Execution Runner may do. Nobody is watching it, so this is an allow
// list: anything not recognised is refused, whatever the state of the run. Interactive sessions are
// not affected. It is not a sandbox (see the runner proposal).
import { lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const RUNNER_MARK = 'AGENT_RUNNER';

const CLI_COMMANDS = [
  'help',
  'status',
  'next',
  'init',
  'claim',
  'start',
  'checkpoint',
  'check',
  'complete',
  'block',
  'pause',
  'handoff',
];

/** Why the state tool refuses a command of a runner session, or null. */
export function cliRefusal(command, values, env) {
  if (!env[RUNNER_MARK]) return null;
  if (command && !CLI_COMMANDS.includes(command)) return `"${command}" needs the user`;
  if (values.force) return '--force needs the user';
  if (values.session !== undefined) return 'a runner session cannot act as another session';
  if (command === 'init') {
    const authorized = (env.AGENT_RUNNER_CARDS ?? '').split(',').filter(Boolean);
    const only = (values.only ?? '').split(',').filter(Boolean);
    if (values.max !== undefined) return '--max needs the user';
    if (only.length === 0 || only.some((n) => !authorized.includes(n.replace('#', '')))) {
      return `init needs --only with cards given to the runner (${authorized.join(',') || 'none'})`;
    }
  }
  return null;
}

/**
 * Splits a command line into simple commands. Returns null for anything whose meaning cannot be read
 * from the text: substitutions, variables, redirections to files, subshells, braces, comments.
 */
export function parseCommand(line) {
  const commands = [[]];
  let word = null;
  let quote = null;
  const endWord = () => {
    if (word !== null) commands.at(-1).push(word);
    word = null;
  };
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quote === "'") {
      if (char === "'") quote = null;
      else word += char;
    } else if (char === '\\') {
      const next = line[(i += 1)];
      if (next === undefined) return null;
      if (next !== '\n') {
        word = (word ?? '') + (quote && !'"\\$`'.includes(next) ? `\\${next}` : next);
      }
    } else if (char === '$' || char === '`') {
      return null;
    } else if (quote === '"') {
      if (char === '"') quote = null;
      else word += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      word ??= '';
    } else if (char === '>') {
      // Only discarding output or joining the standard streams.
      const safe = /^>(&[12]|\s*\/dev\/null)(?=[\s;&|]|$)/.exec(line.slice(i));
      if (!safe) return null;
      if (word === '1' || word === '2') word = null;
      endWord();
      i += safe[0].length - 1;
    } else if ('<(){}'.includes(char) || (char === '#' && word === null)) {
      return null;
    } else if (';&|\n'.includes(char)) {
      endWord();
      commands.push([]);
    } else if (/\s/.test(char)) {
      endWord();
    } else {
      word = (word ?? '') + char;
    }
  }
  if (quote) return null;
  endWord();
  return commands.filter((words) => words.length > 0);
}

const NAME = /^\w[\w./-]*$/;
const PUSHABLE = /^(feat|fix|docs|chore|refactor|test|perf|build|ci|style)\/\w[\w./-]*$/;
const isFlag = (arg) => arg.startsWith('-');
const only = (args, flags, positional = () => false) =>
  args.every((arg) => (isFlag(arg) ? flags.includes(arg) : positional(arg)));
const readOnly = (args) => !args.some((arg) => /^--(ou|ext|textc)/.test(arg));

function commitAllowed(args) {
  for (let i = 0; i < args.length; i += 1) {
    if (['-m', '-F'].includes(args[i])) i += 1;
    else if (isFlag(args[i]) && !/^(-q|--quiet|--$|--message=|--file=)/.test(args[i])) return false;
  }
  return true;
}

const GIT = {
  status: readOnly,
  diff: readOnly,
  log: readOnly,
  show: readOnly,
  branch: (args) => only(args, ['--show-current', '--list', '--all', '-a', '-r', '-v', '-vv']),
  switch: (args) => only(args, ['-c', '--create'], (arg) => NAME.test(arg)),
  pull: (args) => args.includes('--ff-only') && only(args, ['--ff-only'], (arg) => NAME.test(arg)),
  fetch: (args) => only(args, ['--prune', '-p', '--quiet', '-q'], (arg) => NAME.test(arg)),
  add: (args) =>
    only(args, ['--'], (arg) => !/^:|[*?]|^\.\/?$|(^|\/)(HANDOFF\.md|\.env)/.test(arg)),
  commit: commitAllowed,
  // One shape only: no force, delete, mirror, refspec or push to main can be written with it.
  push: (args) =>
    args.length === 3 && args[0] === '-u' && args[1] === 'origin' && PUSHABLE.test(args[2]),
};

// Not db:migrate or db:seed: without extra environment they reach the shared database.
const SCRIPTS = [
  'lint',
  'typecheck',
  'test',
  'build',
  'format',
  'format:check',
  'test:agent',
  'db:generate',
];

function pnpmAllowed(args) {
  if (args[0] === 'install') return only(args.slice(1), ['--frozen-lockfile']);
  if (args[0] === '--filter') {
    const [, workspace, script, ...rest] = args;
    if (!/^@tms\/[\w-]+$/.test(workspace ?? '') || !SCRIPTS.includes(script)) return false;
    return rest.length === 0 || (script === 'test' && rest.every((arg) => !isFlag(arg)));
  }
  const [script, ...rest] = args[0] === 'run' ? args.slice(1) : args;
  return SCRIPTS.includes(script) && rest.length === 0;
}

function dockerAllowed([action, ...args]) {
  if (action === 'exec') return args[0] === 'tms-e2e-pg';
  if (action === 'stop') return args.length === 1 && args[0] === 'tms-e2e-pg';
  if (action !== 'run' || args.slice(0, 4).join(' ') !== '-d --rm --name tms-e2e-pg') return false;
  const options = args.slice(4, -1);
  return (
    args.at(-1) === 'postgres:17-alpine' &&
    options.length % 2 === 0 &&
    options.every((value, i) =>
      i % 2
        ? true
        : (value === '-e' && /^POSTGRES_\w+=\w+$/.test(options[i + 1])) ||
          (value === '-p' && options[i + 1] === '127.0.0.1:55432:5432'),
    )
  );
}

const PROGRAMS = {
  git: ([sub, ...args]) => Object.hasOwn(GIT, sub) && GIT[sub](args),
  gh: ([group, action, ...args]) =>
    group === 'pr' &&
    ['create', 'view', 'list', 'checks'].includes(action) &&
    !args.some((arg) => /^(-R|--repo)/.test(arg)),
  node: ([script, ...args]) => {
    const command = args.find((arg) => !isFlag(arg));
    return (
      script === 'tools/agent/cli.mjs' &&
      (command === undefined || CLI_COMMANDS.includes(command)) &&
      !args.some((arg) => /^--(force|session)/.test(arg))
    );
  },
  pnpm: pnpmAllowed,
  docker: dockerAllowed,
  cat: () => true,
  echo: () => true,
  grep: () => true,
  head: () => true,
  ls: () => true,
  pwd: () => true,
  tail: () => true,
  true: () => true,
  wc: () => true,
};

function bashRefusal(line) {
  const commands = parseCommand(line);
  if (!commands) {
    return 'substitutions, variables, file redirections, subshells and comments are not allowed';
  }
  const refused = commands.find(
    ([program, ...args]) => !Object.hasOwn(PROGRAMS, program) || !PROGRAMS[program](args),
  );
  return refused ? `"${refused.join(' ').slice(0, 200)}" is not on the list` : null;
}

/** The path with symbolic links resolved, also for a file that does not exist yet. */
function realPath(path) {
  try {
    return realpathSync(path);
  } catch {
    // A link that leads nowhere could point anywhere once written through.
    if (lstatSync(path, { throwIfNoEntry: false })) throw new Error(`cannot resolve ${path}`);
    return join(realPath(dirname(path)), basename(path));
  }
}

function fileRefusal(file, dir) {
  if (!file) return 'no file path';
  const path = relative(realPath(dir), realPath(resolve(dir, file)));
  const parts = path.split(sep);
  const outside = isAbsolute(path) || parts[0] === '..';
  const reserved =
    ['.git', '.claude', '.githooks'].includes(parts[0]) ||
    (parts[0] === '.agent' && path !== join('.agent', 'ready.json')) ||
    path.startsWith(join('tools', 'agent') + sep) ||
    (parts.at(-1).startsWith('.env') && parts.at(-1) !== '.env.example');
  return outside || reserved ? `writing ${file} is not allowed` : null;
}

const TRELLO = 'mcp__claude_ai_Trello__';
const TRELLO_READS = ['trelloReadBoard', 'trelloReadList', 'trelloReadCard', 'trelloReadChecklist'];
const idOf = (value) =>
  String(value ?? '')
    .split('/')
    .pop();

function mcpRefusal(tool, input, config) {
  const name = tool.startsWith(TRELLO) ? tool.slice(TRELLO.length) : null;
  if (TRELLO_READS.includes(name)) return null;
  if (name !== 'trelloWriteCard') return `the tool ${tool} is not on the list`;
  if (input.action === 'add_comment') return null;
  // The destinations come from the config, which the session cannot edit.
  const lists = Object.values(config.trello.listIds).map(idOf);
  if (input.action === 'move' && !input.boardId && lists.includes(idOf(input.listId))) return null;
  return input.action === 'move'
    ? 'cards may only be moved to In Progress or Review'
    : `the card action "${input.action}" needs the user`;
}

/** Why a tool call of a runner session is refused, or null. */
export function runnerRefusal(tool, input = {}, { dir, config }) {
  if (tool === 'Bash') return bashRefusal(input.command ?? '');
  if (['Edit', 'Write', 'NotebookEdit'].includes(tool)) {
    return fileRefusal(input.file_path ?? input.notebook_path, dir);
  }
  return tool?.startsWith('mcp__') ? mcpRefusal(tool, input, config) : null;
}
