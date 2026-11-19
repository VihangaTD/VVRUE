import {
  DetailsTable,
  EmailShell,
  Eyebrow,
  Paragraph,
  PrimaryButton,
  SAMPLE_BRAND,
  Title,
  type EmailBrandProps,
} from "@/lib/email/components";

export type PaymentFailedProps = {
  brand: EmailBrandProps;
  firstName: string;
  orderNumber: string;
  total: string;
  provider: string;
  /** Order page: "Continue to payment" while the hold lasts. */
  orderUrl: string;
  /** When the reserved items go back on sale, if still held. */
  holdUntil: string | null;
};

export const paymentFailedSubject = (props: Pick<PaymentFailedProps, "orderNumber">) =>
  `Payment for order ${props.orderNumber} didn't go through`;

/**
 * Sent only when a payment that was still processing (e.g. a PayPal review)
 * is later declined: the shopper left thinking it would go through. Instant
 * declines are shown on the checkout page instead.
 */
export default function PaymentFailedEmail(props: PaymentFailedProps) {
  return (
    <EmailShell
      brand={props.brand}
      preview="Nothing was charged. You can try another payment method."
      footerNote={`You're receiving this because you started order ${props.orderNumber}.`}
    >
      <Eyebrow>Order {props.orderNumber}</Eyebrow>
      <Title>Payment not completed</Title>
      <Paragraph>
        {props.firstName ? `${props.firstName}, ` : ""}
        {props.provider} couldn&apos;t complete your payment of {props.total}, so nothing was
        charged.
      </Paragraph>
      <Paragraph>
        {props.holdUntil
          ? `Your items are reserved until ${props.holdUntil}. Pay with another card or PayPal account to keep them.`
          : "If you'd still like the pieces, check your bag and try again."}
      </Paragraph>
      <PrimaryButton href={props.orderUrl}>Try another payment</PrimaryButton>
      <DetailsTable
        rows={[
          { label: "Order", value: props.orderNumber },
          { label: "Amount", value: props.total },
        ]}
      />
    </EmailShell>
  );
}

PaymentFailedEmail.PreviewProps = {
  brand: SAMPLE_BRAND,
  firstName: "Alex",
  orderNumber: "VV-001042",
  total: "$131.28",
  provider: "PayPal",
  orderUrl: "https://www.example.com/orders/sample-token",
  holdUntil: "3:45 PM UTC",
} satisfies PaymentFailedProps;
