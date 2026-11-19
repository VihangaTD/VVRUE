import {
  DetailsTable,
  EmailShell,
  Eyebrow,
  ItemsTable,
  Paragraph,
  PrimaryButton,
  SAMPLE_BRAND,
  Subheading,
  Title,
  TotalsTable,
  type EmailBrandProps,
  type EmailLine,
  type EmailTotal,
} from "@/lib/email/components";

export type AdminNewOrderProps = {
  brand: EmailBrandProps;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  total: string;
  paymentMethod: string | null;
  shippingMethod: string | null;
  shipTo: string;
  lines: EmailLine[];
  totals: EmailTotal[];
  /** The admin order page (requires signing in). */
  adminUrl: string;
  attention: string | null;
};

export const adminNewOrderSubject = (
  props: Pick<AdminNewOrderProps, "orderNumber" | "total" | "attention">,
) =>
  `${props.attention ? "[Needs attention] " : ""}New order ${props.orderNumber} · ${props.total}`;

/** Store notification for every verified paid order. */
export default function AdminNewOrderEmail(props: AdminNewOrderProps) {
  return (
    <EmailShell
      brand={props.brand}
      preview={`${props.customerName} paid ${props.total}.`}
      footerNote="Store notification. Change where these go with ADMIN_NOTIFICATION_EMAIL or Settings → Store."
    >
      <Eyebrow>New order</Eyebrow>
      <Title>{props.orderNumber}</Title>
      <Paragraph>
        {props.customerName} paid {props.total}. The order is ready to fulfil.
      </Paragraph>
      {props.attention ? (
        <Paragraph>
          <strong>Needs attention:</strong> {props.attention}
        </Paragraph>
      ) : null}
      <PrimaryButton href={props.adminUrl}>Open in admin</PrimaryButton>
      <DetailsTable
        rows={[
          { label: "Customer", value: `${props.customerName} (${props.customerEmail})` },
          { label: "Ship to", value: props.shipTo },
          ...(props.shippingMethod ? [{ label: "Delivery", value: props.shippingMethod }] : []),
          ...(props.paymentMethod ? [{ label: "Payment", value: props.paymentMethod }] : []),
        ]}
      />
      <Subheading>Items</Subheading>
      <ItemsTable lines={props.lines} />
      <TotalsTable totals={props.totals} />
    </EmailShell>
  );
}

AdminNewOrderEmail.PreviewProps = {
  brand: SAMPLE_BRAND,
  orderNumber: "VV-001042",
  customerName: "Alex Rivera",
  customerEmail: "alex@example.com",
  total: "$131.28",
  paymentMethod: "PayPal",
  shippingMethod: "Standard",
  shipTo: "New York, NY, US",
  lines: [
    {
      name: "Faded Logo Heavyweight Tee",
      size: "L",
      color: "Washed Black",
      quantity: 1,
      total: "$58.00",
    },
  ],
  totals: [{ label: "Total", value: "$131.28", strong: true }],
  adminUrl: "https://www.example.com/admin/orders/sample",
  attention: null,
} satisfies AdminNewOrderProps;
