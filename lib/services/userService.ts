import { currentUser } from '@clerk/nextjs/server'
import prisma from '@/lib/prisma'
import { EncryptionService } from '@/lib/security/encryption'

// lastLoginAt is refreshed at most hourly, not on every request.
const LOGIN_STAMP_MS = 3_600_000

export class UserService {
  static async getCurrentUser() {
    const clerkUser = await currentUser()
    if (!clerkUser) return null

    let user = await prisma.user.findUnique({
      where: { clerkId: clerkUser.id }
    })

    if (!user) {
      // Only an address the person has proved they own. Taking the first one
      // listed would let anyone who added a stranger's address to their
      // sign-in claim that stranger's account below.
      const primary = clerkUser.emailAddresses.find(e => e.id === clerkUser.primaryEmailAddressId)
      if (primary?.verification?.status !== 'verified') throw new Error('No verified email on this sign-in')
      const email = primary.emailAddress

      const emailHash = EncryptionService.emailHash(email)

      // Check if this email exists under a different Clerk ID (e.g. dev→prod migration)
      const existingByEmail = await prisma.user.findFirst({
        where: { emailHash: { in: EncryptionService.emailHashCandidates(email) } },
      })

      if (existingByEmail) {
        // Re-link the existing account to the new Clerk production ID
        user = await prisma.user.update({
          where: { id: existingByEmail.id },
          data: {
            clerkId: clerkUser.id,
            emailHash,
            firstName: clerkUser.firstName ?? existingByEmail.firstName,
            lastName: clerkUser.lastName ?? existingByEmail.lastName,
            lastLoginAt: new Date(),
          },
        })
      } else {
        const encryptedEmail = EncryptionService.encrypt(email)
        try {
          user = await prisma.user.create({
            data: {
              clerkId: clerkUser.id,
              emailEncrypted: encryptedEmail.encrypted,
              emailIv: encryptedEmail.iv,
              emailTag: encryptedEmail.tag,
              emailHash,
              firstName: clerkUser.firstName,
              lastName: clerkUser.lastName,
              lastLoginAt: new Date(),
            },
          })
        } catch (e) {
          // A new member's first page fires several requests at once; another
          // one created the row first.
          user = await prisma.user.findUnique({ where: { clerkId: clerkUser.id } })
          if (!user) throw e
        }
      }
    } else if (!user.lastLoginAt || Date.now() - user.lastLoginAt.getTime() > LOGIN_STAMP_MS) {
      await prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() }
      })
    }

    return user
  }
}
