import unittest
from overture_adapter import _feature_to_result, _tile_bounds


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

    def test_maps_computer_hardware_and_semiconductor_business_categories(self):
        hardware={"properties":{"names":{"primary":"Example Computer Hardware"},"taxonomy":{"primary":"computer_hardware"},"confidence":0.9,"websites":["https://example.com"]}}
        self.assertIsNotNone(_feature_to_result(hardware,"computer hardware manufacturers","Port Harcourt, Nigeria"))
        chip={"properties":{"names":{"primary":"Example Semiconductor"},"taxonomy":{"primary":"semiconductor"},"confidence":0.9}}
        self.assertIsNotNone(_feature_to_result(chip,"semiconductor manufacturers","Port Harcourt, Nigeria"))

    def test_rejects_wrong_category_and_low_confidence(self):
        feature={"properties":{"names":{"primary":"Generic Shop"},"taxonomy":{"primary":"clothing_store"},"confidence":0.9}}
        self.assertIsNone(_feature_to_result(feature,"schools","Owerri"))
        feature["properties"]["taxonomy"]["primary"]="school"
        feature["properties"]["confidence"]=0.1
        self.assertIsNone(_feature_to_result(feature,"schools","Owerri"))

    def test_splits_country_bounds_into_small_global_tiles(self):
        tiles = _tile_bounds([2.7, 4.2, 14.7, 13.9])
        self.assertGreater(len(tiles), 1)
        self.assertLessEqual(len(tiles), 256)
        for west, south, east, north in tiles:
            self.assertLessEqual(east - west, 0.75)
            self.assertLessEqual(north - south, 0.75)

    def test_rejects_whole_world_single_job(self):
        with self.assertRaises(ValueError):
            _tile_bounds([-180.0, -90.0, 180.0, 90.0])

    def test_skips_permanently_closed_places(self):
        feature={"properties":{"names":{"primary":"Closed School"},"taxonomy":{"primary":"school"},"operating_status":"permanently_closed"}}
        self.assertIsNone(_feature_to_result(feature,"schools","Owerri"))


if __name__=="__main__": unittest.main()
