import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { ScoreSubmission } from '../../../tetris/src/highScoreRules';
import type { ScoreStore } from './api';

/** A DynamoDB table keyed by `name` (string) with a numeric `score`. */
export class DynamoScoreStore implements ScoreStore {
  private readonly client: DynamoDBDocumentClient;

  constructor(
    private readonly tableName: string,
    client: DynamoDBClient = new DynamoDBClient({}),
  ) {
    this.client = DynamoDBDocumentClient.from(client);
  }

  // One item per player name keeps the table small, so a full scan is cheap.
  async list(): Promise<readonly ScoreSubmission[]> {
    const entries: ScoreSubmission[] = [];
    let startKey: Record<string, string> | undefined;
    do {
      const page = await this.client.send(
        new ScanCommand({
          TableName: this.tableName,
          ProjectionExpression: '#name, score',
          ExpressionAttributeNames: { '#name': 'name' },
          ExclusiveStartKey: startKey,
        }),
      );
      for (const item of page.Items ?? []) {
        const { name, score } = item;
        if (typeof name === 'string' && typeof score === 'number') {
          entries.push({ name, score });
        }
      }
      startKey = page.LastEvaluatedKey;
    } while (startKey);
    return entries;
  }

  async submit({ name, score }: ScoreSubmission): Promise<void> {
    try {
      await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { name },
          UpdateExpression: 'SET score = :score, updatedAt = :now',
          // Only raise a score: a lower one for the same name leaves the table as it is.
          ConditionExpression: 'attribute_not_exists(#name) OR score < :score',
          ExpressionAttributeNames: { '#name': 'name' },
          ExpressionAttributeValues: { ':score': score, ':now': new Date().toISOString() },
        }),
      );
    } catch (err) {
      if (!(err instanceof ConditionalCheckFailedException)) {
        throw err;
      }
    }
  }
}
