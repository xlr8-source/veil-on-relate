interface RunCommand {
  target: string;
  command: string;
  detail: string;
  lastLine?: string;
}

export const RUN_COMMANDS: readonly RunCommand[] = [
  { target: 'verify', command: 'make verify', detail: 'Check the source manifest and test the verifier. Run the worked example read-only and print the Cypher, rows and Relate’s time.' },
  { target: 'insights-check', command: 'npm --prefix web ci', detail: 'Install the web dependencies for the Insights check with Node.js 22.12 or newer.' },
  { target: 'insights-check', command: 'make insights-check', detail: 'Check that the Relate CLI, the tab store and the recorded file hold the same rows.', lastLine: 'insights-check: PASS' },
];
