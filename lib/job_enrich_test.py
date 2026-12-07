import unittest
from datetime import datetime, timedelta, timezone

from lib import job_enrich

NOW = datetime(2026, 12, 6, tzinfo=timezone.utc)


class PickTest(unittest.TestCase):
    def test_yeni_once_islenmis_ve_kapanmis_atlanir(self):
        jobs = [
            {"id": "a", "url": "u1", "foundAt": "2026-12-01"},
            {"id": "b", "url": "u2", "foundAt": "2026-12-05"},
            {"id": "c", "url": "u3", "foundAt": "2026-12-04", "stale": True},
            {"id": "d", "url": "u4", "foundAt": "2026-12-03"},
            {"id": "e", "url": None, "foundAt": "2026-12-06"},
        ]
        details = {"d": {"status": "ok", "v": job_enrich.VERSION}}
        self.assertEqual([j["id"] for j in job_enrich.pick(jobs, details, 10, NOW)], ["b", "a"])
        self.assertEqual([j["id"] for j in job_enrich.pick(jobs, details, 1, NOW)], ["b"])

    def test_basarisiz_bekleme_sonrasi_en_fazla_iki_kez(self):
        old = NOW - timedelta(days=job_enrich.RETRY_DAYS + 1)
        jobs = [{"id": x, "url": "u", "foundAt": "2026-12-01"} for x in "abc"]
        details = {
            "a": {"status": "no_text", "checkedAt": old, "tries": 1, "v": 2},    # tekrar denenir
            "b": {"status": "no_text", "checkedAt": NOW - timedelta(days=1), "tries": 1, "v": 2},  # henuz erken
            "c": {"status": "robots", "checkedAt": old, "tries": 2, "v": 2},     # hakki doldu
        }
        self.assertEqual([j["id"] for j in job_enrich.pick(jobs, details, 10, NOW)], ["a"])


    def test_eski_surum_kayit_yeniden_islenir(self):
        jobs = [{"id": "a", "url": "u", "foundAt": "2026-12-01"}]
        self.assertEqual(len(job_enrich.pick(jobs, {"a": {"status": "ok"}}, 10, NOW)), 1)


    def test_kapanan_kayit_tekrar_islenmez(self):
        jobs = [{"id": "a", "url": "u", "foundAt": "2026-12-01"}]
        d = {"a": {"status": "closed", "v": job_enrich.VERSION, "checkedAt": NOW - timedelta(days=99), "tries": 1}}
        self.assertEqual(job_enrich.pick(jobs, d, 10, NOW), [])


class WorkdayTest(unittest.TestCase):
    def test_api_adresi(self):
        self.assertEqual(job_enrich.workday_api("https://zeiss.wd3.myworkdayjobs.com/en-US/External/job/Jena/X_JR1?src=a"),
                         "https://zeiss.wd3.myworkdayjobs.com/wday/cxs/zeiss/External/job/Jena/X_JR1")
        self.assertIsNone(job_enrich.workday_api("https://jobs.smartrecruiters.com/Bosch/1"))

    def test_html_metin(self):
        self.assertEqual(job_enrich._html_text("<p>A &amp; B</p><ul><li>C</li></ul>"), "A & B\n C")


class MergeTest(unittest.TestCase):
    def test_dolu_alan_ezilmez_kapanan_stale_olur(self):
        job = {"id": "a", "deadline": "2027-01-01", "requirements": []}
        d = {"status": "ok", "deadline": "2027-02-01", "requirements": ["Excel"], "preferred": [], "language": "de",
             "requirementsEn": ["Excel skills"],
             "durationMonths": 6, "closed": True}
        out = job_enrich.merge(job, d)
        self.assertEqual(out["deadline"], "2027-01-01")
        self.assertEqual(out["requirements"], ["Excel"])
        self.assertEqual(out["requirementsEn"], ["Excel skills"])
        self.assertEqual(out["language"], "de")
        self.assertNotIn("preferred", out)
        self.assertTrue(out["closed"])

    def test_kapanan_ilan_stale_olur(self):
        self.assertTrue(job_enrich.merge({"id": "a"}, {"status": "closed"})["closed"])

    def test_basarisiz_kayit_eklenmez(self):
        job = {"id": "a"}
        self.assertEqual(job_enrich.merge(job, {"status": "robots"}), {"id": "a"})


class RobotsTest(unittest.TestCase):
    def test_yasak_yol(self):
        r = job_enrich.Robots()
        rp = job_enrich.urllib.robotparser.RobotFileParser()
        rp.parse(["User-agent: *", "Disallow: /jobs/private"])
        r._cache["https://x.com"] = rp
        self.assertTrue(r.allowed("https://x.com/jobs/1"))
        self.assertFalse(r.allowed("https://x.com/jobs/private/2"))


if __name__ == "__main__":
    unittest.main()
