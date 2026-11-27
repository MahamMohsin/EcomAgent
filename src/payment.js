// Payment options for Gift Studio. The customer chooses one before confirming.
// Bank details below are DEMO placeholders: replace them with the shop's real account.
export const paymentMethods = {
  cod: { label: 'Cash on delivery (COD)', labelUr: 'Cash on delivery (COD)' },
  bank_transfer: { label: 'Bank transfer', labelUr: 'Bank transfer' },
};
export const bankDetails = {
  bank: 'Meezan Bank',
  accountTitle: 'Gift Studio',
  accountNumber: '0000-0000000000 (demo account)',
};
export const PAYMENT_QUESTION = 'How would you like to pay: cash on delivery (COD) or bank transfer?';
export const paymentProblem = fields => (fields.paymentMethod in paymentMethods ? null : PAYMENT_QUESTION);
export const paymentLabel = method => paymentMethods[method]?.label || 'Not chosen';
// Payment status saved on the order.
//   collect_on_delivery -> rider collects cash; becomes paid when the order is Delivered.
//   awaiting_transfer   -> customer sends money; seller marks it received.
//   paid                -> money received.
export const initialPaymentStatus = method => (method === 'bank_transfer' ? 'awaiting_transfer' : 'collect_on_delivery');
export const paymentStatusLabels = {
  collect_on_delivery: 'Collect cash on delivery',
  awaiting_transfer: 'Waiting for bank transfer',
  paid: 'Paid',
};
