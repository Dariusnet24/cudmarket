import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import type { TxClient } from './walletService';

export async function notify(
  userId: string,
  input: {
    type: string;
    title: string;
    body: string;
    data?: Prisma.InputJsonValue;
    createdById?: string;
  },
  tx?: TxClient,
) {
  const client = tx ?? prisma;
  return client.notification.create({
    data: {
      userId,
      type: input.type,
      title: input.title.slice(0, 160),
      body: input.body.slice(0, 1000),
      data: input.data,
      createdById: input.createdById,
    },
  });
}

export async function notifyMany(
  userIds: string[],
  input: {
    type: string;
    title: string;
    body: string;
    data?: Prisma.InputJsonValue;
    createdById?: string;
  },
  tx?: TxClient,
) {
  const client = tx ?? prisma;
  if (userIds.length === 0) return;
  await client.notification.createMany({
    data: userIds.map((userId) => ({
      userId,
      type: input.type,
      title: input.title.slice(0, 160),
      body: input.body.slice(0, 1000),
      data: input.data,
      createdById: input.createdById,
    })),
  });
}
