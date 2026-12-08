import type { HighScores } from './scoring';

// Minimal typing for the parts of the AWS SDK v2 (loaded by a script tag) that this game uses.
interface AwsCredentials {
  readonly expired: boolean;
}

interface AwsRequest<T> {
  promise(): Promise<T>;
}

interface S3Client {
  putObject(params: { Key: string; Body: string }): AwsRequest<object>;
  getObject(params: { Key: string }): AwsRequest<{ Body: Uint8Array }>;
}

interface AwsSdk {
  config: { update(options: { region: string; credentials: AwsCredentials }): void };
  CognitoIdentityCredentials: new (params: { IdentityPoolId: string }) => AwsCredentials;
  S3: new (options: { apiVersion: string; params: { Bucket: string } }) => S3Client;
}

declare global {
  interface Window {
    AWS?: AwsSdk;
  }
}

const HIGH_SCORES_KEY = 'highScores.json';

let s3: S3Client | undefined;

// Created on first use so a blocked or offline SDK script does not stop the game loading.
function getS3(): S3Client {
  if (s3) {
    return s3;
  }
  const { AWS } = window;
  if (!AWS) {
    throw new Error('AWS SDK not loaded');
  }
  AWS.config.update({
    region: 'ap-southeast-2',
    credentials: new AWS.CognitoIdentityCredentials({
      IdentityPoolId: 'ap-southeast-2:8ea26655-f662-4e06-8a59-caf42ed6ed69',
    }),
  });
  s3 = new AWS.S3({
    apiVersion: '2006-03-01',
    params: { Bucket: 'atkins-tetris-game' },
  });
  return s3;
}

export async function saveHighScores(highScores: HighScores): Promise<void> {
  try {
    await getS3()
      .putObject({ Key: HIGH_SCORES_KEY, Body: JSON.stringify({ highScores }) })
      .promise();
    console.log('Saved high scores');
  } catch (err) {
    console.error(err);
  }
}

/** Returns the stored high scores, or null if they could not be loaded. */
export async function getHighScores(): Promise<HighScores | null> {
  try {
    const data = await getS3().getObject({ Key: HIGH_SCORES_KEY }).promise();
    const parsed: { highScores?: HighScores } = JSON.parse(new TextDecoder('utf-8').decode(data.Body));
    return parsed.highScores ?? null;
  } catch (err) {
    console.error(err);
    return null;
  }
}
