import {
  EmailShell,
  Eyebrow,
  Paragraph,
  PrimaryButton,
  SAMPLE_BRAND,
  Title,
  type EmailBrandProps,
} from "@/lib/email/components";

export type OrderCancelledProps = {
  brand: EmailBrandProps;
  firstName: string;
  orderNumber: string;
  orderUrl: string;
  /** Refund still to come, issued, or not applicable. */
  refundNote: string;
};

export const orderCancelledSubject = (props: Pick<OrderCancelledProps, "orderNumber">) =>
  `Order ${props.orderNumber} was cancelled`;

/** Sent when staff cancel a paid order. */
export default function OrderCancelledEmail(props: OrderCancelledProps) {
  return (
    <EmailShell
      brand={props.brand}
      preview="Your order was cancelled before it shipped."
      footerNote={`You're receiving this because you placed order ${props.orderNumber}.`}
    >
      <Eyebrow>Order {props.orderNumber}</Eyebrow>
      <Title>Order cancelled</Title>
      <Paragraph>
        {props.firstName ? `${props.firstName}, y` : "Y"}our order was cancelled before it shipped.{" "}
        {props.refundNote}
      </Paragraph>
      <Paragraph>
        If you didn&apos;t expect this, reply to this email and we&apos;ll explain.
      </Paragraph>
      <PrimaryButton href={props.orderUrl}>View your order</PrimaryButton>
    </EmailShell>
  );
}

OrderCancelledEmail.PreviewProps = {
  brand: SAMPLE_BRAND,
  firstName: "Alex",
  orderNumber: "VV-001042",
  orderUrl: "https://www.example.com/orders/sample-token",
  refundNote:
    "Your payment is being refunded to the original method; you'll get a separate email once it's done.",
} satisfies OrderCancelledProps;
