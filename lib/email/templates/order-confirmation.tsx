import {
  AddressLines,
  DetailsTable,
  EmailShell,
  Eyebrow,
  ItemsTable,
  Paragraph,
  PrimaryButton,
  Rule,
  SAMPLE_BRAND,
  Subheading,
  Title,
  TotalsTable,
  type EmailBrandProps,
  type EmailLine,
  type EmailTotal,
} from "@/lib/email/components";

export type OrderConfirmationProps = {
  brand: EmailBrandProps;
  firstName: string;
  orderNumber: string;
  placedAt: string;
  orderUrl: string;
  lines: EmailLine[];
  totals: EmailTotal[];
  shippingAddress: string[];
  shippingMethod: string | null;
  paymentMethod: string | null;
};

export const orderConfirmationSubject = (
  props: Pick<OrderConfirmationProps, "brand" | "orderNumber">,
) => `Your ${props.brand.storeName} order ${props.orderNumber} is confirmed`;

/** Sent once the payment is verified by Stripe or PayPal (never from the success page). */
export default function OrderConfirmationEmail(props: OrderConfirmationProps) {
  return (
    <EmailShell
      brand={props.brand}
      preview={`Order ${props.orderNumber} confirmed. We'll email you when it ships.`}
      footerNote={`You're receiving this because you placed order ${props.orderNumber}.`}
    >
      <Eyebrow>Order {props.orderNumber}</Eyebrow>
      <Title>Thank you{props.firstName ? `, ${props.firstName}` : ""}</Title>
      <Paragraph>
        Your payment went through and your order is confirmed. We&apos;ll email you the tracking
        details as soon as it ships.
      </Paragraph>
      <PrimaryButton href={props.orderUrl}>View your order</PrimaryButton>

      <Subheading>What you ordered</Subheading>
      <ItemsTable lines={props.lines} />
      <TotalsTable totals={props.totals} />

      <Rule />
      <Subheading>Shipping to</Subheading>
      <AddressLines lines={props.shippingAddress} />
      <Subheading>Order details</Subheading>
      <DetailsTable
        rows={[
          { label: "Order", value: props.orderNumber },
          { label: "Placed", value: props.placedAt },
          ...(props.shippingMethod ? [{ label: "Delivery", value: props.shippingMethod }] : []),
          ...(props.paymentMethod ? [{ label: "Paid with", value: props.paymentMethod }] : []),
        ]}
      />
    </EmailShell>
  );
}

OrderConfirmationEmail.PreviewProps = {
  brand: SAMPLE_BRAND,
  firstName: "Alex",
  orderNumber: "VV-001042",
  placedAt: "Nov 3, 2026",
  orderUrl: "https://www.example.com/orders/sample-token",
  lines: [
    {
      name: "Faded Logo Heavyweight Tee",
      size: "L",
      color: "Washed Black",
      quantity: 1,
      total: "$58.00",
    },
    { name: "Everyday Regular Tee", size: "M", color: "Faded Navy", quantity: 2, total: "$76.00" },
  ],
  totals: [
    { label: "Subtotal", value: "$134.00" },
    { label: "Discount (WELCOME10)", value: "−$13.40" },
    { label: "Shipping", value: "Free" },
    { label: "Tax", value: "$10.68" },
    { label: "Total", value: "$131.28", strong: true },
  ],
  shippingAddress: ["Alex Rivera", "1 Test Street", "New York, NY 10001", "US"],
  shippingMethod: "Standard (3–7 business days)",
  paymentMethod: "PayPal",
} satisfies OrderConfirmationProps;
