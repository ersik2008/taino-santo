import { PrivacyDocument } from "@/components/privacy-document";
export const metadata = {title:"Конфиденциальность | Тайный Санта"};
export default async function Page({searchParams}:{searchParams:Promise<{lang?:string}>}) {
  const {lang} = await searchParams;
  return <PrivacyDocument kind="privacy" initialLocale={lang === "en" || lang === "kk" ? lang : "ru"}
    operator={process.env.PRIVACY_OPERATOR_NAME || ""} email={process.env.PRIVACY_CONTACT_EMAIL || ""}/>;
}
