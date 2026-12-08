import { defineBackend } from '@aws-amplify/backend';
import { Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { FunctionUrlAuthType, HttpMethod } from 'aws-cdk-lib/aws-lambda';
import { highScoresFunction } from './functions/high-scores/resource';

// The Tetris high score table (ADR 0002): one Lambda behind a public function URL, and one
// DynamoDB table that only that Lambda can read and write.
const backend = defineBackend({ highScoresFunction });
const lambda = backend.highScoresFunction.resources.lambda;

const table = new Table(Stack.of(lambda), 'HighScoresTable', {
  partitionKey: { name: 'name', type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
  // Scores outlive the stack: deleting the backend must not delete the table.
  removalPolicy: RemovalPolicy.RETAIN,
});
// Least privilege: reading the table is a Scan, and a submission is a conditional UpdateItem.
table.grant(lambda, 'dynamodb:Scan', 'dynamodb:UpdateItem');
backend.highScoresFunction.addEnvironment('HIGH_SCORES_TABLE_NAME', table.tableName);

// The Amplify build sets AWS_BRANCH. A personal `npx ampx sandbox` does not: it serves Vite's dev server,
// and Amplify deletes a sandbox's table with the sandbox whatever the removal policy says.
const allowedOrigin = process.env['AWS_BRANCH'] ? 'https://games.paulatkins.com.au' : 'http://localhost:5173';

const url = lambda.addFunctionUrl({
  authType: FunctionUrlAuthType.NONE,
  cors: {
    allowedOrigins: [allowedOrigin],
    allowedMethods: [HttpMethod.GET, HttpMethod.POST],
    allowedHeaders: ['content-type'],
    maxAge: Duration.hours(1),
  },
});

backend.addOutput({ custom: { highScoresUrl: url.url } });
