#!/usr/bin/env node
// PostToolUse hook: after Claude edits a .js file, check it still parses.
// Exit code 2 sends the error back to Claude so it fixes it straight away.
const { spawnSync } = require('node:child_process');

let input = '';
process.stdin.on('data', d => (input += d));
process.stdin.on('end', () => {
  let file;
  try {
    const data = JSON.parse(input);
    file = data.tool_input?.file_path ?? data.tool_response?.filePath;
  } catch {
    process.exit(0);
  }
  if (!file || !file.endsWith('.js')) process.exit(0);
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    process.stderr.write(`Syntax error in ${file}:\n${result.stderr}`);
    process.exit(2);
  }
});
