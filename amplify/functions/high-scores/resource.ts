import { defineFunction } from '@aws-amplify/backend';

export const highScoresFunction = defineFunction({
  name: 'high-scores',
  entry: './handler.ts',
  runtime: 24,
  memoryMB: 256,
  timeoutSeconds: 5,
});
