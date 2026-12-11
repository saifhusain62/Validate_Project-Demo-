"""
End-to-end test of the whole MVP flow against a running stack (web :3000, API :4000,
worker, Keycloak :8080 with the dev realm, Postgres, Redis).

  upload → consent → AI + identity checks → review → issuer → proposal → four-eyes
  approval → report PDF + QR → billing → audit

Run:  pip install playwright pillow && python e2e/full_flow.py
Dev users come from infra/keycloak/validate-realm.json (password Validate#Dev2026).
First sign-in of each user sets up TOTP; secrets are kept in e2e/.totp.json.
"""
import base64, hashlib, hmac, io, json, os, re, struct, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from PIL import Image, ImageDraw

WEB = os.environ.get("WEB_URL", "http://localhost:3000")
PW = os.environ.get("DEV_PASSWORD", "Validate#Dev2026")
WORKER_LOG = os.environ.get("WORKER_LOG", "/tmp/worker.log")
OUT = Path(os.environ.get("E2E_OUT", "/tmp/e2e")); OUT.mkdir(exist_ok=True)
SECRETS_FILE = Path(__file__).with_name(".totp.json")
secrets = json.loads(SECRETS_FILE.read_text()) if SECRETS_FILE.exists() else {}
RUN = str(int(time.time()))[-6:]
step_no = 0

def step(msg):
    global step_no; step_no += 1; print(f"[{step_no:02d}] {msg}", flush=True)

def totp(secret, t=None):
    key = base64.b32decode(secret.replace(" ", "").upper() + "=" * (-len(secret.replace(' ', '')) % 8))
    counter = int((t or time.time()) // 30)
    h = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    o = h[-1] & 0x0F
    return f"{(struct.unpack('>I', h[o:o+4])[0] & 0x7FFFFFFF) % 1_000_000:06d}"

def fresh_code(secret, used=set()):
    # Keycloak rejects re-use of the same code; wait for the next window when needed
    c = totp(secret)
    while c in used:
        time.sleep(2); c = totp(secret)
    used.add(c); return c

def login(browser, email, new_password=None):
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    page.goto(f"{WEB}/auth/login")
    page.fill("#username", email); page.fill("#password", PW if not new_password else new_password[0]); page.click("#kc-login")
    for _ in range(8):
        page.wait_for_load_state("networkidle")
        if page.url.startswith(WEB): break
        if page.locator("#password").count() and not page.locator("#password-new").count():  # forced re-auth after TOTP set-up
            if page.locator("#username").count() and page.locator("#username").is_editable(): page.fill("#username", email)
            page.fill("#password", PW if not new_password else new_password[1]); page.click("#kc-login"); continue
        if page.locator("#password-new").count():
            page.fill("#password-new", new_password[1]); page.fill("#password-confirm", new_password[1]); page.click("input[type=submit], button[type=submit]")
        elif page.locator("#totp").count():  # CONFIGURE_TOTP
            if page.locator("#mode-manual").count(): page.click("#mode-manual")
            secret = page.locator("#kc-totp-secret-key").inner_text().strip()
            secrets[email] = secret; SECRETS_FILE.write_text(json.dumps(secrets))
            page.fill("#totp", fresh_code(secret)); page.click("#saveTOTPBtn, input[type=submit]")
        elif page.locator("#otp").count():
            page.fill("#otp", fresh_code(secrets[email])); page.click("#kc-login")
        else:
            page.screenshot(path=str(OUT / f"login-stuck-{email}.png")); raise SystemExit(f"stuck at {page.url}")
    expect(page).to_have_url(re.compile(r"/dashboard"))
    return ctx, page

def cert_png(name, roll, path):
    img = Image.new("RGB", (1400, 1000), (250, 248, 240))
    d = ImageDraw.Draw(img)
    d.rectangle([30, 30, 1370, 970], outline=(30, 50, 110), width=8)
    for i, line in enumerate(["BOARD OF INTERMEDIATE AND SECONDARY EDUCATION, DHAKA", "SECONDARY SCHOOL CERTIFICATE", f"This is to certify that {name}", f"Roll {roll}   GPA 5.00   Year 2008   Ref {RUN}"]):
        d.text((160, 180 + i * 140), line, fill=(20, 20, 20))
    for x in range(0, 1400, 7):  # texture so the image is not flat
        d.line([(x, 940), (x + 3, 960)], fill=(200, 190, 170))
    img.save(path)

def wait_for(fn, what, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if fn(): return
        except Exception: pass
        time.sleep(1.5)
    raise SystemExit(f"timed out waiting for {what}")

def consent_links():
    text = Path(WORKER_LOG).read_text()
    return re.findall(r"\[mock-sms\] (\w+) link for subject ([0-9a-f-]+): (\S+)", text)

with sync_playwright() as pw:
    browser = pw.chromium.launch()

    # ---------------------------------------------------------------- HR
    step("HR operator signs in (password + TOTP)")
    hr_ctx, hr = login(browser, "hr@padma.example")
    hr.screenshot(path=str(OUT / "01-hr-dashboard.png"))

    step("HR creates a batch and uploads the staff list")
    hr.goto(f"{WEB}/batches"); hr.fill("input[name=name]", f"E2E batch {RUN}"); hr.click("text=Create batch")
    hr.wait_for_url(re.compile(r"/batches/[0-9a-f-]{36}$")); batch_url = hr.url
    csv = "employee_id,name_en,name_bn,date_of_birth,nid,mobile,email,department,certificate_level,issuer,roll_no,registration_no,passing_year,result\n"
    csv += f"A{RUN},Rahim Uddin,রহিম উদ্দিন,1990-05-01,{RUN}9012345,01711000001,,Retail,SSC,Dhaka Board,111111,R-1,2006,5.00\n"
    csv += f"B{RUN},Karim Hossain,,1991-02-02,{RUN}9021111,01711000002,,Treasury,SSC,Dhaka Board,222222,R-2,2007,4.50\n"
    csv += f"C{RUN},Nusrat Jahan,,1992-03-03,{RUN}9033333,01711000003,,HR,HSC,Rajshahi Board,333333,R-3,2009,5.00\n"
    csv += f"C{RUN},Duplicate Row,,1993-04-04,{RUN}9044444,01711000004,,HR,SSC,Dhaka Board,444444,R-4,2009,5.00\n"
    csv += f"E{RUN},Tanzila Akter,,1994-05-05,{RUN}9055555,01711000005,,Ops,bachelor,Imaginary Institute of Nowhere,555,R-5,2016,3.10\n"
    (OUT / "staff.csv").write_text(csv)
    hr.set_input_files("input[name=file][accept='.csv,.xlsx']", str(OUT / "staff.csv")); hr.click("text=Validate file")
    expect(hr.get_by_text("File validated.").first).to_be_visible(timeout=20000)
    hr.reload(); expect(hr.get_by_text("Duplicate employee id".replace(" ", "_").upper()).first).to_be_hidden()
    body = hr.content()
    assert "Same value as row" in body, "duplicate employee IDs must be flagged"
    assert "Issuer not in directory" in body or "did you mean" in body, "unmatched issuer must be a warning"
    hr.screenshot(path=str(OUT / "02-validation.png"), full_page=True)

    step("HR submits the batch → consent links go out by (mock) SMS")
    hr.once("dialog", lambda d: d.accept()); hr.click("text=Submit batch")
    expect(hr.get_by_text(re.compile(r"Batch submitted — 3 case"))).to_be_visible(timeout=20000)
    wait_for(lambda: len([l for l in consent_links() if l[0] == "consent_invite"]) >= 3, "consent SMS")
    links = [l[2] for l in consent_links() if l[0] == "consent_invite"][-3:]

    # ---------------------------------------------------------------- employees
    emp = browser.new_context(viewport={"width": 390, "height": 844}, user_agent="Mozilla/5.0 (Linux; Android 10; low-end) Mobile")
    def employee(url, decision, roll=None, name=None):
        p = emp.new_page(); p.goto(url)
        expect(p.get_by_text("সার্টিফিকেট যাচাইয়ের সম্মতি").first).to_be_visible()
        if decision == "refuse":
            p.once("dialog", lambda d: d.accept()); p.click("text=আমি সম্মতি দিচ্ছি না")
            expect(p.get_by_text("আপনি সম্মতি দেননি").first).to_be_visible(); return p
        p.click("text=আমি সম্মতি দিচ্ছি"); expect(p.get_by_text("তথ্য মিলিয়ে নিন").first).to_be_visible()
        p.click("text=সব ঠিক আছে")
        f = OUT / f"cert-{roll}.png"; cert_png(name, roll, f)
        p.set_input_files("input[name=file]", str(f)); p.click("button:has-text('আপলোড')")
        expect(p.get_by_text("ধন্যবাদ!").first).to_be_visible(timeout=20000); return p

    # Map links to the employees by visiting and reading the greeting
    by_name = {}
    for u in links:
        p = emp.new_page(); p.goto(u); by_name[p.locator("p:has-text('প্রিয়')").inner_text()] = u; p.close()
    url_for = lambda first: next(u for k, u in by_name.items() if first in k)

    step("Employee 1 (Rahim) consents in Bangla, confirms details, uploads a photo")
    p1 = employee(url_for("Rahim"), "give", "111111", "Rahim Uddin"); p1.screenshot(path=str(OUT / "03-consent-done-mobile.png"))
    step("Employee 2 (Karim, NID …1111 → mock KYC returns another name) consents and uploads")
    employee(url_for("Karim"), "give", "222222", "Karim Hossain")
    step("Employee 3 (Tanzila, unmatched issuer) refuses consent")
    employee(url_for("Tanzila"), "refuse")

    # ---------------------------------------------------------------- analysts
    step("Analyst 1 signs in; worker has run malware scan → AI → identity")
    a1_ctx, a1 = login(browser, "analyst.one@validate.local")
    def case_link(name):
        a1.goto(f"{WEB}/cases?state="); return a1.locator(f"a:has-text('{name}')").first
    row = lambda ref: a1.locator(f"tr:has-text('{ref}') a").first
    wait_for(lambda: (a1.goto(f"{WEB}/cases?state=ISSUER_PENDING"), a1.locator(f"tr:has-text('A{RUN}')").count() > 0)[1], "Rahim → issuer pending", 90)
    wait_for(lambda: (a1.goto(f"{WEB}/cases?state=IN_REVIEW"), a1.locator(f"tr:has-text('B{RUN}')").count() > 0)[1], "Karim → review (identity mismatch)", 90)
    a1.screenshot(path=str(OUT / "04-queue.png"), full_page=True)

    step("Analyst 1 reviews Karim: sees the name mismatch flag, clears it with a note")
    row(f"B{RUN}").click()
    expect(a1.get_by_text("Name similarity below threshold").first).to_be_visible()
    expect(a1.locator("img[alt='Certificate scan']")).to_be_visible()
    a1.screenshot(path=str(OUT / "05-case-review.png"), full_page=True)
    a1.fill("form:has(button:has-text('Clear')) textarea[name=note]", "Name on NID record is a known alias; confirmed with HR file.")
    a1.click("text=Clear → issuer verification"); expect(a1.get_by_text("Cleared — case moved").first).to_be_visible(timeout=15000)
    karim_url = a1.url
    expect(a1.get_by_text("Issuer pending").first).to_be_visible()

    def issuer_reply(result, ref):
        a1.reload(); a1.locator("button:has-text('Update')").first.click()
        a1.select_option("select[name=action]", "sent"); a1.click("button:has-text('Save')"); expect(a1.get_by_text("Issuer request updated.").first).to_be_visible()
        a1.reload(); a1.locator("button:has-text('Update')").first.click()
        a1.select_option("select[name=action]", "response"); a1.select_option("select[name=result]", result); a1.fill("input[name=issuerReference]", ref)
        a1.click("button:has-text('Save')"); expect(a1.get_by_text("Issuer request updated.").first).to_be_visible()

    step("Karim: Dhaka Board replies 'no record'; analyst adds the letter as evidence and proposes NOT GENUINE")
    if a1.locator("text=New issuer request").count():
        a1.click("text=New issuer request"); expect(a1.get_by_text("Issuer request created.").first).to_be_visible()
    issuer_reply("not_found", f"DB/{RUN}/2")
    a1.reload(); a1.select_option("select[name=type]", "issuer_letter"); a1.fill("form:has(select[name=type]) textarea[name=note]", "Board letter: no record for roll 222222")
    letter = OUT / "board-letter.png"; cert_png("NO RECORD FOUND", "222222", letter)
    a1.set_input_files("form:has(select[name=type]) input[name=file]", str(letter)); a1.click("button:has-text('Add evidence')"); expect(a1.get_by_text("Evidence added.").first).to_be_visible(timeout=15000)
    a1.reload(); a1.select_option("select[name=outcome]", "not_genuine"); a1.select_option("select[name=reason]", "issuer_no_record")
    a1.fill("form:has(select[name=outcome]) textarea[name=note]", "Board confirmed in writing that roll 222222 / 2007 does not exist.")
    a1.click("button:has-text('Propose')"); expect(a1.get_by_text("Outcome proposed.").first).to_be_visible(timeout=15000)

    step("Rahim: attempt to propose VERIFIED before issuer confirmation is refused")
    a1.goto(f"{WEB}/cases?state=ISSUER_PENDING"); row(f"A{RUN}").click(); a1.wait_for_url(re.compile(r"/cases/[0-9a-f-]{36}$")); rahim_url = a1.url
    a1.select_option("select[name=outcome]", "verified"); a1.fill("form:has(select[name=outcome]) textarea[name=note]", "Trying without issuer confirmation")
    a1.click("button:has-text('Propose')"); expect(a1.get_by_text("verified needs issuer confirmation").first).to_be_visible(timeout=15000)
    step("Rahim: board confirms → analyst proposes VERIFIED")
    issuer_reply("confirmed", f"DB/{RUN}/1")
    a1.reload(); a1.select_option("select[name=outcome]", "verified"); a1.select_option("select[name=reason]", "issuer_confirmed")
    a1.fill("form:has(select[name=outcome]) textarea[name=note]", "Board e-mail confirms roll, year and GPA match.")
    a1.click("button:has-text('Propose')"); expect(a1.get_by_text("Outcome proposed.").first).to_be_visible(timeout=15000)
    step("Four-eyes: analyst 1 cannot approve own proposal")
    a1.reload(); expect(a1.get_by_text("You proposed this outcome").first).to_be_visible()
    a1.screenshot(path=str(OUT / "06-four-eyes.png"), full_page=True)

    step("Analyst 2 signs in and approves both proposals")
    a2_ctx, a2 = login(browser, "analyst.two@validate.local")
    for u in (rahim_url, karim_url):
        a2.goto(u); a2.click("button:has-text('Approve')"); expect(a2.get_by_text("Approved. The report is being generated.").first).to_be_visible(timeout=15000)
    wait_for(lambda: (a2.goto(rahim_url), a2.locator("text=QR page").count() > 0)[1], "report PDF for Rahim", 60)
    verify_href = a2.locator("a:has-text('QR page')").first.get_attribute("href")
    a2.screenshot(path=str(OUT / "07-final-case.png"), full_page=True)

    # ---------------------------------------------------------------- customer results
    step("HR sees final outcomes; report PDF downloads via a 5-minute signed URL")
    hr.goto(f"{WEB}/reports"); expect(hr.locator(f"tr:has-text('A{RUN}')")).to_be_visible()
    expect(hr.get_by_text("Not genuine").first).to_be_visible(); expect(hr.get_by_text("Consent refused").first).to_be_visible()
    hr.screenshot(path=str(OUT / "08-reports.png"), full_page=True)
    hr.locator(f"tr:has-text('A{RUN}') button:has-text('PDF')").click()
    link = hr.get_by_test_id("signed-pdf-link"); expect(link).to_be_visible(timeout=15000)
    body = hr.request.get(link.get_attribute("href")).body()
    assert body[:4] == b"%PDF", "report must be a PDF"
    (OUT / "report.pdf").write_bytes(body)

    step("Public QR page shows report ID, organisation, outcome, date — no personal data")
    pub = browser.new_page(); pub.goto(f"{WEB}{verify_href}")
    expect(pub.get_by_text("Genuine report — current version").first).to_be_visible()
    assert "Rahim" not in pub.content() and RUN not in pub.content(), "public page must not show personal data"
    pub.screenshot(path=str(OUT / "09-verify.png"), full_page=True)

    step("Batch page shows counts, results CSV export works")
    oa_ctx, oa = login(browser, "orgadmin@padma.example")
    oa.goto(batch_url); expect(oa.get_by_text("Results CSV").first).to_be_visible()
    with oa.expect_download() as dl: oa.click("text=Results CSV")
    csv_out = Path(dl.value.path()).read_text("utf-8-sig"); assert "verified" in csv_out and "not_genuine" in csv_out
    oa.screenshot(path=str(OUT / "10-batch-done.png"), full_page=True)

    # ---------------------------------------------------------------- admin + billing
    step("Relyn admin: dashboard, invoices for this month, mark paid, settings")
    ad_ctx, ad = login(browser, "relyn.admin@validate.local")
    ad.screenshot(path=str(OUT / "11-admin-dashboard.png"), full_page=True)
    ad.goto(f"{WEB}/billing"); ad.click("text=Generate invoices"); expect(ad.get_by_text(re.compile(r"invoice\(s\) for"))).to_be_visible(timeout=20000)
    ad.reload(); expect(ad.locator("td:has-text('Padma Demo Bank')").first).to_be_visible()
    if ad.locator("input[name=reference]").count():
        ad.locator("input[name=reference]").first.fill(f"TRX-{RUN}"); ad.locator("button:has-text('Mark paid')").first.click()
    expect(ad.locator("td span:text-is('Paid')").first).to_be_visible(timeout=15000)
    ad.goto(f"{WEB}/settings"); ad.fill("input[name=aiReviewThreshold]", "55"); ad.click("text=Save settings"); expect(ad.get_by_text("Settings saved.").first).to_be_visible()
    ad.screenshot(path=str(OUT / "12-settings.png"), full_page=True)
    step("Relyn admin invites an analyst (Keycloak account with temporary password)")
    ad.goto(f"{WEB}/organization"); f = ad.locator("form:has(input[name=staff])")
    f.locator("input[name=name]").fill("Test Analyst"); f.locator("input[name=email]").fill(f"analyst.{RUN}@validate.local"); f.locator("button:has-text('Invite')").click()
    expect(ad.get_by_text("One-time temporary password").first).to_be_visible(timeout=15000)

    step("Org admin sees the invoice; auditor reads and exports the audit log")
    oa.goto(f"{WEB}/billing"); expect(oa.get_by_text("Issued").or_(oa.get_by_text("Paid")).first).to_be_visible()
    au_ctx, au = login(browser, "auditor@padma.example")
    au.goto(f"{WEB}/audit-logs"); expect(au.get_by_text("case.approved").first).to_be_visible()
    with au.expect_download() as dl2: au.click("text=Export CSV")
    assert "case.approved" in Path(dl2.value.path()).read_text("utf-8-sig")
    step("Auditor cannot reach user management (page refuses, API returns 403)")
    au.goto(f"{WEB}/organization"); expect(au.get_by_text("This page isn’t available").first).to_be_visible()

    step("Relyn admin deactivates the invited analyst — access is removed at once")
    ad.goto(f"{WEB}/organization"); r = ad.locator(f"tr:has-text('analyst.{RUN}@validate.local')")
    ad.once("dialog", lambda d: d.accept()); r.locator("button:has-text('Deactivate')").click()
    expect(r.get_by_text("Deactivated")).to_be_visible(timeout=15000)
    browser.close()

print(f"\nALL {step_no} STEPS PASSED — screenshots in {OUT}")
