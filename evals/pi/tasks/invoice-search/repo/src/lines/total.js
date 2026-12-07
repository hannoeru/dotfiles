export const lineTotal = (line) => line.unitPrice * line.quantity * (1 - (line.discount ?? 0));
