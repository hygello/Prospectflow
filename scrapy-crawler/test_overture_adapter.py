import unittest
from overture_adapter import _feature_to_result


class OvertureAdapterTests(unittest.TestCase):
    def test_maps_a_real_school_and_only_published_contacts(self):
        feature={"id":"place-1","geometry":{"type":"Point","coordinates":[7.5,5.5]},"properties":{"id":"place-1","names":{"primary":"Example Academy"},"taxonomy":{"primary":"school","hierarchy":["education","school"]},"basic_category":"school","confidence":0.92,"websites":["https://example.edu.ng"],"emails":[],"phones":["+2348000000000"],"addresses":[{"locality":"Owerri","region":"Imo","country":"NG"}]}}
        result=_feature_to_result(feature,"schools","Owerri, Imo, Nigeria")
        self.assertIsNotNone(result)
        self.assertEqual(result["title"],"Example Academy")
        self.assertEqual(result["website"],"https://example.edu.ng")
        self.assertIsNone(result["email"])
        self.assertEqual(result["phone"],"+2348000000000")
        self.assertEqual(result["source"],"overture_maps")

    def test_rejects_wrong_category_and_low_confidence(self):
        feature={"properties":{"names":{"primary":"Generic Shop"},"taxonomy":{"primary":"clothing_store"},"confidence":0.9}}
        self.assertIsNone(_feature_to_result(feature,"schools","Owerri"))
        feature["properties"]["taxonomy"]["primary"]="school"
        feature["properties"]["confidence"]=0.1
        self.assertIsNone(_feature_to_result(feature,"schools","Owerri"))

    def test_skips_permanently_closed_places(self):
        feature={"properties":{"names":{"primary":"Closed School"},"taxonomy":{"primary":"school"},"operating_status":"permanently_closed"}}
        self.assertIsNone(_feature_to_result(feature,"schools","Owerri"))


if __name__=="__main__": unittest.main()
