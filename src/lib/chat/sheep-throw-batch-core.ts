export const maxSheepThrowRecipients = 50;

export function normalizeSheepThrowRecipients(value: unknown, throwerId: string) {
  if (!Array.isArray(value) || !value.length || value.length > maxSheepThrowRecipients) {
    throw new Error(`Choose between 1 and ${maxSheepThrowRecipients} online recipients.`);
  }

  const recipients = new Set<string>();

  for (const item of value) {
    if (typeof item !== "string" || !item.trim() || item.length > 100) {
      throw new Error("Choose valid online recipients.");
    }

    const userId = item.trim();

    if (userId === throwerId) {
      throw new Error("Choose someone else to throw at.");
    }

    recipients.add(userId);
  }

  return [...recipients];
}

export function sheepThrowGroupCost(recipientCount: number, costPerThrow: number, freeThrowAvailable: boolean) {
  if (!Number.isInteger(recipientCount) || recipientCount < 0 || recipientCount > maxSheepThrowRecipients ||
    !Number.isInteger(costPerThrow) || costPerThrow < 0 || costPerThrow > 1_000_000) {
    throw new Error("Invalid throw cost or recipient count.");
  }

  return Math.max(0, recipientCount - (freeThrowAvailable ? 1 : 0)) * costPerThrow;
}
