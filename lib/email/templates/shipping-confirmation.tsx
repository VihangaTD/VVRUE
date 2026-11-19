import { Link } from "react-email";

import {
  AddressLines,
  DetailsTable,
  EmailShell,
  Eyebrow,
  ItemsTable,
  link,
  Paragraph,
  PrimaryButton,
  SAMPLE_BRAND,
  Subheading,
  Title,
  type EmailBrandProps,
  type EmailLine,
} from "@/lib/email/components";

export type ShippingConfirmationProps = {
  brand: EmailBrandProps;
  firstName: string;
  orderNumber: string;
  orderUrl: string;
  carrier: string;
  trackingNumber: string;
  trackingUrl: string | null;
  lines: EmailLine[];
  shippingAddress: string[];
  /** The tracking number changed after the first shipping email. */
  updated?: boolean;
};

export const shippingConfirmationSubject = (
  props: Pick<ShippingConfirmationProps, "orderNumber" | "updated">,
) =>
  props.updated
    ? `Updated tracking for order ${props.orderNumber}`
    : `Your order ${props.orderNumber} is on its way`;

/** Sent when staff mark the order shipped (and again if the tracking number changes). */
export default function ShippingConfirmationEmail(props: ShippingConfirmationProps) {
  return (
    <EmailShell
      brand={props.brand}
      preview={`${props.carrier} tracking ${props.trackingNumber}`}
      footerNote={`You're receiving this because you placed order ${props.orderNumber}.`}
    >
      <Eyebrow>Order {props.orderNumber}</Eyebrow>
      <Title>{props.updated ? "New tracking number" : "It's on its way"}</Title>
      <Paragraph>
        {props.updated
          ? `${props.firstName ? `${props.firstName}, w` : "W"}e've updated the tracking for your parcel. Use the new details below.`
          : `${props.firstName ? `Good news, ${props.firstName}: y` : "Y"}our order has left the studio and is with ${props.carrier}.`}
      </Paragraph>
      {props.trackingUrl ? (
        <PrimaryButton href={props.trackingUrl}>Track your parcel</PrimaryButton>
      ) : null}
      <DetailsTable
        rows={[
          { label: "Carrier", value: props.carrier },
          {
            label: "Tracking number",
            value: props.trackingUrl ? (
              <Link href={props.trackingUrl} style={link}>
                {props.trackingNumber}
              </Link>
            ) : (
              props.trackingNumber
            ),
          },
          { label: "Order", value: props.orderNumber },
        ]}
      />
      {props.trackingUrl ? null : (
        <Paragraph>
          Use the tracking number on {props.carrier}&apos;s website to follow it.
        </Paragraph>
      )}
      <Subheading>In the parcel</Subheading>
      <ItemsTable lines={props.lines} />
      <Subheading>Shipping to</Subheading>
      <AddressLines lines={props.shippingAddress} />
      <Paragraph>
        <Link href={props.orderUrl} style={link}>
          View your order
        </Link>
      </Paragraph>
    </EmailShell>
  );
}

ShippingConfirmationEmail.PreviewProps = {
  brand: SAMPLE_BRAND,
  firstName: "Alex",
  orderNumber: "VV-001042",
  orderUrl: "https://www.example.com/orders/sample-token",
  carrier: "UPS",
  trackingNumber: "1Z999AA10123456784",
  trackingUrl: "https://www.ups.com/track?tracknum=1Z999AA10123456784",
  lines: [
    {
      name: "Faded Logo Heavyweight Tee",
      size: "L",
      color: "Washed Black",
      quantity: 1,
      total: "$58.00",
    },
  ],
  shippingAddress: ["Alex Rivera", "1 Test Street", "New York, NY 10001", "US"],
} satisfies ShippingConfirmationProps;
