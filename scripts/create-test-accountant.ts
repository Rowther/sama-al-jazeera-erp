import { PrismaClient, Role } from "@prisma/client"
import bcrypt from "bcryptjs"

const prisma = new PrismaClient()

async function main() {
  const email = "test.accountant@samaaljazeera.com"
  const plainPassword = "password123"
  const password = await bcrypt.hash(plainPassword, 12)

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      role: "ACCOUNTANT" as Role,
      isActive: true,
      password,
    },
    create: {
      email,
      name: "Test Accountant",
      role: "ACCOUNTANT" as Role,
      password,
      isActive: true,
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
    },
  })

  console.log("Test accountant ready:", user)
  console.log(`Login credentials: ${email} / ${plainPassword}`)
}

main()
  .catch((err) => {
    console.error("Failed to create test accountant:", err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
