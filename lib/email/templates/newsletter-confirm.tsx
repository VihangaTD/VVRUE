import { Link } from "react-email";

import {
  EmailShell,
  link,
  Paragraph,
  PrimaryButton,
  SAMPLE_BRAND,
  Title,
  type EmailBrandProps,
} from "@/lib/email/components";

export type NewsletterConfirmProps = {
  brand: EmailBrandProps;
  confirmUrl: string;
  unsubscribeUrl: string;
};

export const newsletterConfirmSubject = (props: Pick<NewsletterConfirmProps, "brand">) =>
  `Confirm your ${props.brand.storeName} subscription`;

/** Double opt-in confirmation for the newsletter. */
export default function NewsletterConfirmEmail(props: NewsletterConfirmProps) {
  return (
    <EmailShell
      brand={props.brand}
      preview="One click and you're on the list for drops and restocks."
      footerNote="Didn't sign up? Ignore this email and you won't be subscribed."
    >
      <Title>Confirm you&apos;re in</Title>
      <Paragraph>
        One click and you&apos;ll get first access to drops and restocks. A couple of emails a
        month, never more.
      </Paragraph>
      <PrimaryButton href={props.confirmUrl}>Confirm subscription</PrimaryButton>
      <Paragraph>
        <Link href={props.unsubscribeUrl} style={link}>
          Unsubscribe
        </Link>
      </Paragraph>
    </EmailShell>
  );
}

NewsletterConfirmEmail.PreviewProps = {
  brand: SAMPLE_BRAND,
  confirmUrl: "https://www.example.com/newsletter/confirm?token=sample",
  unsubscribeUrl: "https://www.example.com/newsletter/unsubscribe?token=sample",
} satisfies NewsletterConfirmProps;
