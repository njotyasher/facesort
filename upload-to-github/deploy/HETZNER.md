# Put FaceSort online with Hetzner

About 15 minutes of clicking, then about 10 minutes of waiting. You don't need a domain name:
the site gets a free secure address like `https://203-0-113-10.sslip.io`.

## 1. Create the account
1. Go to **hetzner.com/cloud** → **Sign up**, then add a card or PayPal.
   Hetzner may ask for an ID check or a small prepayment on new accounts.
2. Open the **Hetzner Console** → **New project** → name it `FaceSort`.

## 2. Create the server
Click **Add Server**, then choose:

| Setting | Choose |
|---|---|
| Location | Falkenstein or Nuremberg (Germany) or Helsinki (Finland) |
| Image | **Ubuntu 24.04** |
| Type | **Shared vCPU**, at least **2 vCPU, 4 GB RAM, 40 GB disk** (the cheapest that matches) |
| Networking | keep **Public IPv4** on (people need it to reach the site) |
| SSH keys | skip it if you don't know what it is |
| Volumes | none needed for up to about 3,000 photos |
| Backups | optional: tick it for a daily copy (costs a little extra) |
| **Cloud config** | paste **everything** from `deploy/cloud-config.yaml` |

Before pasting, change the lines in the cloud config:
- `OWNER_PASSCODE="CHANGE-ME"`: your own passcode, letters, numbers and dashes, at least 12 characters.
- the 4 privacy lines: your name or your school's name, a contact, the server country, and your data protection authority.

Click **Create & Buy now**.

## 3. Wait, then open your site
After about 10 minutes, click the server → **Console** (the `>_` button). The last lines show:

```
[facesort] READY: https://203-0-113-10.sslip.io   owner passcode: ...
```

Open that address and sign in with your owner passcode.
If you don't see READY yet, wait a few more minutes: the first start builds everything.

## 4. Sorting day: make it fast, then make it cheap
1. **Before uploading:** in the Console, select the server → **Power off**, then **Rescale**.
   Pick a bigger type (for example 8 or 16 vCPU), and choose **"CPU and RAM only"**.
   Keep the disk the same, otherwise you can't go back to the small size.
   Then **Power on**. FaceSort automatically uses all the new cores.
2. Upload your photos and let them sort. You can close the page.
   The album page shows when sorting has finished.
3. **When sorting is done:** Power off → Rescale back to the small type → Power on.
   Parents can download from the small server without any problem.

Hetzner bills by the hour, so the big size for a few hours costs only a few euros.

## 5. When the event is over
Delete the album in FaceSort, or let it delete itself on its end date.
To stop all costs: **Server → Delete**, plus any volume or backups you added.

## Extra safety (recommended, free)
Console → **Firewalls** → **Create firewall**: allow inbound **TCP 80** and **TCP 443** from everywhere,
and **TCP 22** only from your own address (or not at all). Apply it to the FaceSort server.

## Updating FaceSort later
Open the server **Console**, log in as `root` with the password Hetzner emailed you, and type:
`facesort-update`. Your photos, names and passcodes are kept.
Forgot the owner passcode? Log in the same way and type: `cat /root/FACESORT-README.txt`
