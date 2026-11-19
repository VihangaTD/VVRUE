import { Text } from "react-email";

import {
  color,
  DetailsTable,
  EmailShell,
  Eyebrow,
  Paragraph,
  SAMPLE_BRAND,
  Title,
  type EmailBrandProps,
} from "@/lib/email/components";

export type ContactNotificationProps = {
  brand: EmailBrandProps;
  name: string;
  email: string;
  topic: string;
  orderNumber: string | null;
  message: string;
  receivedAt: string;
};

export const contactNotificationSubject = (
  props: Pick<ContactNotificationProps, "topic" | "name">,
) => `Contact form: ${props.topic} from ${props.name}`;

/** Store notification for a contact form message. Reply goes straight to the sender. */
export default function ContactNotificationEmail(props: ContactNotificationProps) {
  return (
    <EmailShell
      brand={props.brand}
      preview={props.message.slice(0, 120)}
      footerNote="Store notification from the contact form. Reply to answer the sender directly."
    >
      <Eyebrow>Contact form</Eyebrow>
      <Title>{props.topic}</Title>
      <DetailsTable
        rows={[
          { label: "From", value: `${props.name} (${props.email})` },
          ...(props.orderNumber ? [{ label: "Order", value: props.orderNumber }] : []),
          { label: "Received", value: props.receivedAt },
        ]}
      />
      <Text
        style={{
          fontFamily: "Arial, Helvetica, sans-serif",
          fontSize: "15px",
          lineHeight: "24px",
          color: color.ink,
          whiteSpace: "pre-wrap",
          borderLeft: `3px solid ${color.rule}`,
          padding: "4px 0 4px 14px",
          margin: "20px 0",
        }}
      >
        {props.message}
      </Text>
      <Paragraph>Reply to this email to answer {props.name}.</Paragraph>
    </EmailShell>
  );
}

ContactNotificationEmail.PreviewProps = {
  brand: SAMPLE_BRAND,
  name: "Alex Rivera",
  email: "alex@example.com",
  topic: "Sizing question",
  orderNumber: null,
  message: "Hi! I'm usually a medium. Would the heavyweight tee in M fit oversized?",
  receivedAt: "Nov 3, 2026, 2:15 PM UTC",
} satisfies ContactNotificationProps;
