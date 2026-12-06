"""Ilan dizini testleri. Kokten: python -m unittest lib.job_index_test (Firestore gerekmez)."""
import json
import unittest
from datetime import datetime, timedelta, timezone

from lib import job_index

T0 = datetime(2026, 11, 1, tzinfo=timezone.utc)


def offer(i, title, company, url, location="Munich, Germany", source="company_greenhouse", days=0, **kw):
    return {"id": f"o{i}", "title": title, "company": company, "url": url, "location": location, "source": source,
            "scrapedAt": T0 + timedelta(days=days), "postedDate": kw.pop("posted", None), **kw}


class DedupeTest(unittest.TestCase):
    def test_same_job_from_two_sources_is_one_listing(self):
        jobs = job_index.build([
            offer(1, "Praktikant Supply Chain (m/w/d)", "Robert Bosch GmbH", "https://www.arbeitsagentur.de/jobsuche/jobdetail/10000-1", source="arbeitsagentur"),
            offer(2, "Praktikant Supply Chain (w/m/d)", "Bosch", "https://jobs.smartrecruiters.com/BoschGroup/7430001234?trk=x", source="company_smartrecruiters", days=1),
        ])
        self.assertEqual(len(jobs), 1)
        # Ana baglanti sirket sitesi; iki kaynak da kartta
        self.assertIn("smartrecruiters", jobs[0]["url"])
        self.assertEqual(len(jobs[0]["links"]), 2)

    def test_tracking_params_do_not_duplicate(self):
        jobs = job_index.build([
            offer(1, "Data Intern", "Acme", "https://boards.greenhouse.io/acme/jobs/123?gh_src=abc"),
            offer(2, "Data Intern", "Acme", "https://boards.greenhouse.io/acme/jobs/123", days=2),
        ])
        self.assertEqual(len(jobs), 1)
        self.assertNotIn("links", jobs[0])

    def test_multi_city_job_is_one_card_with_cities(self):
        jobs = job_index.build([
            offer(1, "Logistics Intern", "Acme", "https://acme.example/jobs/1", location="Hamburg, Germany"),
            offer(2, "Logistics Intern", "Acme", "https://acme.example/jobs/2", location="Berlin, Germany", days=1),
        ])
        self.assertEqual(len(jobs), 1)
        self.assertEqual(sorted(jobs[0]["cities"]), ["Berlin", "Hamburg"])

    def test_different_jobs_stay_apart(self):
        jobs = job_index.build([
            offer(1, "Logistics Intern", "Acme", "https://acme.example/jobs/1"),
            offer(2, "Finance Intern", "Acme", "https://acme.example/jobs/2"),
            offer(3, "Logistics Intern", "Other Co", "https://other.example/jobs/9"),
        ])
        self.assertEqual(len(jobs), 3)
        self.assertEqual(len({j["id"] for j in jobs}), 3)

    def test_id_is_stable_when_a_new_copy_arrives(self):
        first = job_index.build([offer(1, "Quality Intern", "Acme", "https://acme.example/jobs/5")])
        later = job_index.build([
            offer(9, "Quality Intern (m/f/d)", "ACME GmbH", "https://www.arbeitsagentur.de/jobsuche/jobdetail/x-1", source="arbeitsagentur", days=5),
            offer(1, "Quality Intern", "Acme", "https://acme.example/jobs/5"),
        ])
        self.assertEqual(len(later), 1)
        self.assertEqual(first[0]["id"], later[0]["id"])


class SummaryTest(unittest.TestCase):
    def test_fields_for_the_list_screen(self):
        j = job_index.build([offer(1, "Intern", "Acme", "https://acme.example/jobs/1", location="Munich, Germany (Hybrid)", posted="2026-10-30")])[0]
        self.assertEqual((j["city"], j["countryCode"], j["workMode"], j["postedAt"]), ("Munich", "DE", "hybrid", "2026-10-30"))
        self.assertTrue(j["foundAt"].startswith("2026-11-01"))
        self.assertNotIn(":", j["id"])  # Firestore belge kimligine uygun
        self.assertFalse(j["stale"])

    def test_newest_first_and_chunks_respect_limit(self):
        offers = [offer(i, f"Intern {i}", f"Company {i}", f"https://c{i}.example/jobs/{i}", days=i) for i in range(50)]
        jobs = job_index.build(offers)
        self.assertEqual(jobs[0]["title"], "Intern 49")
        parts = job_index.chunk(jobs, limit=2_000)
        self.assertGreater(len(parts), 1)
        self.assertEqual(sum(len(p) for p in parts), 50)
        for p in parts:
            self.assertLessEqual(len(json.dumps(p, ensure_ascii=False).encode()), 2_000 + 16 * len(p))


if __name__ == "__main__":
    unittest.main()
