import { AppError } from "@/lib/errors";
import { MoneyError, parseAmountToMinor, type CurrencyCode } from "@/lib/money";

/** Parses a customer-entered amount, mapping failures to a field validation error. */
export function parseAmountField(value: string, currency: CurrencyCode, field = "amount"): bigint {
  try {
    const minor = parseAmountToMinor(value, currency);
    if (minor <= 0n) throw new MoneyError("Amount must be positive");
    return minor;
  } catch (error) {
    if (error instanceof MoneyError) {
      throw new AppError("VALIDATION_ERROR", "Invalid amount", { fieldErrors: { [field]: ["invalid_amount"] } });
    }
    throw error;
  }
}
