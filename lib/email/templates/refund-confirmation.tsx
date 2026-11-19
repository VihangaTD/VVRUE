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

export type RefundConfirmationProps = {
  brand: EmailBrandProps;
  firstName: string;
  orderNumber: string;
  orderUrl: string;
  amount: string;
  totalRefunded: string;
  fullRefund: boolean;
  provider: string;
  reason: string | null;
};

export const refundConfirmationSubject = (
  props: Pick<RefundConfirmationProps, "orderNumber" | "amount">,
) => `Refund of ${props.amount} for order ${props.orderNumber}`;

/** Sent once the payment provider confirms the refund completed. */
export default function RefundConfirmationEmail(props: RefundConfirmationProps) {
  return (
    <EmailShell
      brand={props.brand}
      preview={`${props.amount} is on its way back to you.`}
      footerNote={`You're receiving this because you placed order ${props.orderNumber}.`}
    >
      <Eyebrow>Order {props.orderNumber}</Eyebrow>
      <Title>{props.fullRefund ? "Refunded in full" : "Refund issued"}</Title>
      <Paragraph>
        {props.firstName ? `${props.firstName}, w` : "W"}e&apos;ve refunded {props.amount} to your
        original payment method ({props.provider}). Depending on your bank it can take 5–10 business
        days to show.
      </Paragraph>
      <DetailsTable
        rows={[
          { label: "This refund", value: props.amount },
          { label: "Refunded so far", value: props.totalRefunded },
          ...(props.reason ? [{ label: "Reason", value: props.reason }] : []),
        ]}
      />
      <PrimaryButton href={props.orderUrl}>View your order</PrimaryButton>
    </EmailShell>
  );
}

RefundConfirmationEmail.PreviewProps = {
  brand: SAMPLE_BRAND,
  firstName: "Alex",
  orderNumber: "VV-001042",
  orderUrl: "https://www.example.com/orders/sample-token",
  amount: "$20.00",
  totalRefunded: "$20.00",
  fullRefund: false,
  provider: "PayPal",
  reason: "Late delivery",
} satisfies RefundConfirmationProps;
