/** Reading a shell command as words, for the hooks that judge one (`shared-tree-guard.mjs`, `publish-ask.mjs`). */

/**
 * The command with every heredoc body taken out: a body is text, whatever it spells.
 *
 * @param {string} command
 * @returns {string}
 */
export function withoutHeredocs(command) {
  const out = [];
  let until = null;
  for (const line of command.split("\n")) {
    if (until !== null) {
      if (line.trim() === until) until = null;
      continue;
    }
    out.push(line);
    const opened = /<<-?\s*(['"]?)([A-Z_][\w-]*)\1/i.exec(line);
    if (opened) until = opened[2];
  }
  return out.join("\n");
}

/**
 * Split a command line into its commands, each a list of words. Separators
 * and spaces inside quotes are text. A word keeps no quotes. A backslash
 * escapes the next character in a POSIX shell and is a path separator in
 * PowerShell.
 *
 * @param {string} command
 * @param {boolean} posix
 * @returns {string[][]}
 */
export function commandsOf(command, posix) {
  const commands = [[]];
  let word = null;
  let quote = null;
  const endWord = () => {
    if (word !== null) commands.at(-1).push(word);
    word = null;
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (posix && c === "\\" && quote === '"' && i + 1 < command.length) word += command[++i];
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      word ??= "";
    } else if (posix && c === "\\" && i + 1 < command.length && command[i + 1] !== "\n") {
      word = (word ?? "") + command[++i];
    } else if (/\s/.test(c) && c !== "\n") {
      endWord();
    } else if (c === "\n" || c === ";" || c === "|" || c === "&" || c === "(" || c === ")" || c === "{" || c === "}") {
      endWord();
      if (commands.at(-1).length) commands.push([]);
    } else {
      word = (word ?? "") + c;
    }
  }
  endWord();
  return commands.filter((words) => words.length);
}
