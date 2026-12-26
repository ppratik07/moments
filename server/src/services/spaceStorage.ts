/**
 * Private object storage for 360° memory spaces.
 *
 * Uses the same R2 client settings and local/remote switch as `../storage`, but
 * objects are only ever read back through this server. Set
 * R2_PRIVATE_BUCKET_NAME to a bucket without public access; without it, the
 * main bucket is used and privacy relies on keys that are never disclosed.
 */
import fs from "fs";
import path from "path";
import { Readable } from "stream";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { useLocalFileStorage } from "../storage";

// Deliberately outside ./uploads, which is served statically.
const privateDir = path.join(process.cwd(), "private-uploads");

let client: S3Client | null = null;

function s3(): S3Client {
  client ??= new S3Client({
    region: "auto",
    endpoint: process.env.R2_ENDPOINT,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID!,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    },
  });
  return client;
}

const bucket = () =>
  process.env.R2_PRIVATE_BUCKET_NAME || process.env.R2_BUCKET_NAME!;

export async function putPrivateFile(
  key: string,
  sourcePath: string,
  size: number,
  contentType: string
): Promise<void> {
  if (useLocalFileStorage()) {
    const target = path.join(privateDir, key);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.copyFile(sourcePath, target);
    return;
  }
  await s3().send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      Body: fs.createReadStream(sourcePath),
      ContentLength: size,
      ContentType: contentType,
    })
  );
}

export async function readPrivateFile(
  key: string,
  range?: { start: number; end: number }
): Promise<Readable> {
  if (useLocalFileStorage()) {
    const file = path.join(privateDir, key);
    await fs.promises.access(file);
    return fs.createReadStream(file, range);
  }
  const response = await s3().send(
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      Range: range ? `bytes=${range.start}-${range.end}` : undefined,
    })
  );
  return response.Body as Readable;
}

export async function deletePrivateFile(key: string): Promise<void> {
  if (useLocalFileStorage()) {
    await fs.promises.rm(path.join(privateDir, key), { force: true });
    return;
  }
  await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}
