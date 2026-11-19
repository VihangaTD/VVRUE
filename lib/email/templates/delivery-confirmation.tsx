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

export type DeliveryConfirmationProps = {
  brand: EmailBrandProps;
  firstName: string;
  orderNumber: string;
  orderUrl: string;
  carrier: string | null;
  trackingNumber: string | null;
};

export const deliveryConfirmationSubject = (
  props: Pick<DeliveryConfirmationProps, "orderNumber">,
) => `Order ${props.orderNumber} was delivered`;

/** Sent when the order is marked delivered. */
export default function DeliveryConfirmationEmail(props: DeliveryConfirmationProps) {
  return (
    <EmailShell
      brand={props.brand}
      preview="Your order has arrived. Enjoy it."
      footerNote={`You're receiving this because you placed order ${props.orderNumber}.`}
    >
      <Eyebrow>Order {props.orderNumber}</Eyebrow>
      <Title>Delivered</Title>
      <Paragraph>
        {props.firstName ? `${props.firstName}, y` : "Y"}our order has been delivered. We hope it
        fits like it was made for you.
      </Paragraph>
      <Paragraph>
        Not there, or something isn&apos;t right? Reply to this email and we&apos;ll sort it out.
      </Paragraph>
      <PrimaryButton href={props.orderUrl}>View your order</PrimaryButton>
      {props.trackingNumber ? (
        <DetailsTable
          rows={[
            ...(props.carrier ? [{ label: "Carrier", value: props.carrier }] : []),
            { label: "Tracking number", value: props.trackingNumber },
          ]}
        />
      ) : null}
    </EmailShell>
  );
}

DeliveryConfirmationEmail.PreviewProps = {
  brand: SAMPLE_BRAND,
  firstName: "Alex",
  orderNumber: "VV-001042",
  orderUrl: "https://www.example.com/orders/sample-token",
  carrier: "UPS",
  trackingNumber: "1Z999AA10123456784",
} satisfies DeliveryConfirmationProps;
