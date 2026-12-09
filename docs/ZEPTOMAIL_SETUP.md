# Email setup (Zoho ZeptoMail)

The backend emails staff their invite and password reset links. Admins never see or share
the links. Until email is set up, adding staff still works, but the invite is not sent and
the admin is told to use "Resend invite" later.

## 1. Create the ZeptoMail account

1. Sign up at https://www.zoho.com/zeptomail/ (pick the India data centre if asked).
2. Add and verify the sending domain (for example `taaksha.com`): ZeptoMail shows DNS
   records (SPF, DKIM, and a CNAME for bounces). Add them at the domain's DNS provider and
   wait for "Verified".
3. Create a Mail Agent, open its **SMTP/API** page, and copy the **Send Mail token** and the
   **API URL** it shows (India accounts: `https://api.zeptomail.in/v1.1/email`).

## 2. Configure the server

Add to `/opt/school-management/.env` on the staging VM (the backend reads this file):

```
ZEPTOMAIL_TOKEN=<Send Mail token>
ZEPTOMAIL_API_URL=https://api.zeptomail.in/v1.1/email
EMAIL_FROM_ADDRESS=noreply@taaksha.com
EMAIL_FROM_NAME=EduNex
```

`EMAIL_FROM_ADDRESS` must be on the verified domain. Links in emails use the first address
in `FRONTEND_URL` (set `APP_URL` to override). Restart the backend container after editing.

## 3. Check it

Add a staff member with your own email address. The toast should say
"Invite emailed to …" and the email should arrive within a minute. If it says the email
could not be sent, the backend log line starting `[staff] invite email` gives ZeptoMail's
reason (usually an unverified domain or a wrong token).

## Local development

Set `EMAIL_PROVIDER=console` in `backend/.env`; emails are printed to the backend log.
