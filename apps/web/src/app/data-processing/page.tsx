import { PrivacyDocument } from "@/components/privacy-document";
export const metadata = {title:"Обработка данных | Тайный Санта"};
export default async function Page({searchParams}:{searchParams:Promise<{lang?:string}>}) {
  const {lang} = await searchParams;
  return <PrivacyDocument kind="processing" initialLocale={lang === "en" || lang === "kk" ? lang : "ru"}
    operator={process.env.PRIVACY_OPERATOR_NAME || ""} email={process.env.PRIVACY_CONTACT_EMAIL || ""}/>;
}
