import crypto from 'node:crypto';
import {
  GIFT_MAX_PER_ROOM,
  type GiftOpenedEvent,
  type GiftSummary,
  type Player,
  type RoomErrorData,
} from '@shared/index.ts';

interface InternalGift {
  id: string;
  senderId: string;
  senderName: string;
  message: string;
  createdAt: number;
  opened: boolean;
  openedAt: number | null;
}

/**
 * Authoritative gift inbox preserving strict message privacy:
 * unopened gift messages are never included in room snapshots or gift:received events.
 */
export class GiftSystem {
  private readonly gifts: InternalGift[] = [];

  private toSummary(gift: InternalGift): GiftSummary {
    if (gift.opened) {
      return {
        id: gift.id,
        senderId: gift.senderId,
        senderName: gift.senderName,
        createdAt: gift.createdAt,
        opened: true,
        openedAt: gift.openedAt,
        message: gift.message,
      };
    }
    return {
      id: gift.id,
      senderId: gift.senderId,
      senderName: gift.senderName,
      createdAt: gift.createdAt,
      opened: false,
      openedAt: null,
    };
  }

  getPublicSummaries(): GiftSummary[] {
    return this.gifts.map((gift) => this.toSummary(gift));
  }

  hasOpenedGift(): boolean {
    return this.gifts.some((gift) => gift.opened);
  }

  sendGift(
    sender: Player,
    plainTextMessage: string,
    now: number,
  ): { ok: true; data: GiftSummary } | { ok: false; error: RoomErrorData } {
    if (sender.role !== 'friend') {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED_ROLE', message: 'Only friends can leave gifts for the Birthday Boy.' },
      };
    }
    if (this.gifts.length >= GIFT_MAX_PER_ROOM) {
      return {
        ok: false,
        error: { code: 'INVALID_STATE', message: 'The gift table is already overflowing!' },
      };
    }

    const gift: InternalGift = {
      id: crypto.randomUUID(),
      senderId: sender.id,
      senderName: sender.name,
      message: plainTextMessage,
      createdAt: now,
      opened: false,
      openedAt: null,
    };

    this.gifts.push(gift);
    return { ok: true, data: this.toSummary(gift) };
  }

  openGift(
    roomCode: string,
    actor: Player,
    giftId: string,
    now: number,
  ): { ok: true; data: GiftOpenedEvent } | { ok: false; error: RoomErrorData } {
    if (actor.role !== 'birthday_boy') {
      return {
        ok: false,
        error: { code: 'UNAUTHORIZED_ROLE', message: 'Only the Birthday Boy can open gifts.' },
      };
    }

    const gift = this.gifts.find((item) => item.id === giftId);
    if (!gift) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'That gift could not be found.' },
      };
    }

    if (!gift.opened) {
      gift.opened = true;
      gift.openedAt = now;
    }

    return {
      ok: true,
      data: {
        roomCode,
        gift: {
          id: gift.id,
          senderId: gift.senderId,
          senderName: gift.senderName,
          createdAt: gift.createdAt,
          opened: true,
          openedAt: gift.openedAt,
          message: gift.message,
        },
        openedById: actor.id,
        timestamp: now,
      },
    };
  }
}
