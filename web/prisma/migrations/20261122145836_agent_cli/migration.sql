-- AlterEnum
ALTER TYPE "LlmKind" ADD VALUE 'AGENT_CLI';

-- AlterTable
ALTER TABLE "ChatThread" ADD COLUMN     "agentSessionId" TEXT;
