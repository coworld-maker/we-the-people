import prisma from '@/lib/prisma'
import { EncryptionService } from '@/lib/security/encryption'
import { BillService } from './billService'

export class VoteService {
  static async castVote(
    userId: string,
    billId: string,
    position: 'yes' | 'no' | 'abstain',
    reasoning?: string,
    confidence?: number,
    isAnonymous: boolean = true,
  ) {
    // undefined = not sent, keep what's stored. Empty = the member cleared it,
    // so erase it (it used to be silently kept).
    let reasoningData: { reasoningEncrypted?: string | null; reasoningIv?: string | null; reasoningTag?: string | null } = {}

    if (reasoning !== undefined && !reasoning.trim()) {
      reasoningData = { reasoningEncrypted: null, reasoningIv: null, reasoningTag: null }
    } else if (reasoning) {
      const encrypted = EncryptionService.encrypt(reasoning)
      reasoningData = {
        reasoningEncrypted: encrypted.encrypted,
        reasoningIv: encrypted.iv,
        reasoningTag: encrypted.tag,
      }
    }

    // No IP address, hashed or not, is stored with a vote: nothing ever used
    // it, and a plain hash of an IP can be reversed by trying them all.
    const vote = await prisma.vote.upsert({
      where: {
        userId_billId: { userId, billId }
      },
      create: {
        userId,
        billId,
        position,
        ...reasoningData,
        confidence,
        isAnonymous,
      },
      update: {
        position,
        ...reasoningData,
        confidence,
        isAnonymous,
        ipHash: null,
        updatedAt: new Date(),
      },
      select: { id: true, position: true, confidence: true, createdAt: true },
    })

    // Update aggregates
    await BillService.updateVoteAggregate(billId)

    // Log audit event
    await prisma.auditLog.create({
      data: {
        eventType: 'VOTE_CAST',
        severity: 'INFO',
        userId,
        // Not the position: the log outlives a changed or deleted vote.
        metadata: { billId },
        message: `Vote cast on bill ${billId}`
      }
    })

    return vote
  }

  static async getUserVote(userId: string, billId: string) {
    const vote = await prisma.vote.findUnique({
      where: {
        userId_billId: { userId, billId }
      }
    })

    if (!vote) return null

    let reasoning = null
    if (vote.reasoningEncrypted && vote.reasoningIv && vote.reasoningTag) {
      try {
        reasoning = EncryptionService.decrypt({
          encrypted: vote.reasoningEncrypted,
          iv: vote.reasoningIv,
          tag: vote.reasoningTag,
        })
      } catch (error) {
        console.error('Failed to decrypt reasoning:', error)
      }
    }

    // Only what the member's own page shows; no ciphertext or hashes.
    return {
      id: vote.id, billId: vote.billId, position: vote.position, confidence: vote.confidence,
      isAnonymous: vote.isAnonymous, createdAt: vote.createdAt, updatedAt: vote.updatedAt, reasoning,
    }
  }

  static async getUserVotes(userId: string, limit: number = 50) {
    return await prisma.vote.findMany({
      where: { userId },
      select: {
        id: true, billId: true, position: true, confidence: true, isAnonymous: true, createdAt: true,
        bill: { select: { id: true, congress: true, billType: true, billNumber: true, title: true, shortTitle: true, status: true, policyArea: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit
    })
  }

  static async deleteVote(userId: string, billId: string) {
    const { count } = await prisma.vote.deleteMany({ where: { userId, billId } })
    if (count === 0) return // already gone: a double click is not an error

    // Update aggregates
    await BillService.updateVoteAggregate(billId)

    // Log audit event
    await prisma.auditLog.create({
      data: {
        eventType: 'VOTE_DELETED',
        severity: 'INFO',
        userId,
        metadata: { billId },
        message: `Vote deleted on bill ${billId}`
      }
    })
  }

  static async getVoteStats(userId: string) {
    const votes = await prisma.vote.groupBy({
      by: ['position'],
      where: { userId },
      _count: true
    })

    return {
      total: votes.reduce((sum, v) => sum + v._count, 0),
      yes: votes.find(v => v.position === 'yes')?._count || 0,
      no: votes.find(v => v.position === 'no')?._count || 0,
      abstain: votes.find(v => v.position === 'abstain')?._count || 0,
    }
  }
}
