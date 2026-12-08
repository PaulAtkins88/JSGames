import type { LambdaFunctionURLEvent, LambdaFunctionURLHandler } from 'aws-lambda';
import { handleRequest } from './api';
import { DynamoScoreStore } from './dynamoScoreStore';

// backend.ts sets this to the table it creates.
const tableName = process.env['HIGH_SCORES_TABLE_NAME'];
if (!tableName) {
  throw new Error('HIGH_SCORES_TABLE_NAME is not set');
}
const store = new DynamoScoreStore(tableName);

function bodyOf(event: LambdaFunctionURLEvent): string | null {
  if (event.body === undefined) {
    return null;
  }
  return event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
}

/** Entry point for the Lambda function URL. CORS is handled by the URL's own config. */
export const handler: LambdaFunctionURLHandler = (event) =>
  handleRequest({ method: event.requestContext.http.method, body: bodyOf(event) }, store);
