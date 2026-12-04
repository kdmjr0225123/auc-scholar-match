# Verified eligibility for live scholarships (source of truth for backfill + tests).
# fields use the families in src/lib/eligibility.ts. Run: python3 scripts/data/eligibility-truth.py
import json, sys
ALL=None
T = {
 "4289dc52-76b3-4bba-a65e-c67a478146d1": dict(name="WTS Strategic Partner Scholarships 2027", gender="female", fields=["transportation","engineering","public_policy"], min_gpa=3.0, conf="medium"),
 "26dc691b-0f25-4ffd-8174-711bc718667f": dict(name="SAA HUSAS 2027", fields=["anthropology"], identity=["underrepresented_minority"], deadline="2027-01-31"),
 "03c30f04-f2cc-4a05-94b7-2c3ed042cdd0": dict(name="GFOA Greathouse 2027", years="junior,senior", fields=["accounting","finance"]),
 "7daa18eb-b4cb-46f2-ac8c-0ca505d0a126": dict(name="GFOA Clark Burrus 2027", years="junior,senior", fields=["public_policy","finance","accounting","economics","business"], identity=["underrepresented_minority"], conf="medium"),
 "cd811c2e-e23a-4ee4-b70f-5218f4b8b938": dict(name="Robert Dole Scholarship for Disabled Students", schools=["morehouse","spelman","clark_atlanta"], identity=["disability"]),
 "8588138f-d419-48f4-8865-361647d6dbef": dict(name="Applegate-Jackson-Parks Future Teacher", fields=["education"]),
 "ea5a73af-39a8-43dd-b803-a436f8c212be": dict(name="RevPart STEM 2027", fields=["stem"]),
 "652773c4-f84b-472a-88ed-b74245fcaf6d": dict(name="DOE CSGF 2027-2028", years="senior", fields=["stem"], enrollment="grad_bound"),
 "4569eeb4-651d-49ee-b398-e57d9b17f2a3": dict(name="Medtronic Spark 2027", years="freshman,sophomore", min_gpa=2.5, fields=["health","engineering","biology","computing"], identity=["low_income"], conf="medium"),
 "701662d8-4466-4a0a-9a23-c31dfa373f82": dict(name="GCA Keller 2027", years="sophomore,junior,senior", fields=["biology","environmental","agriculture"]),
 "6884fff6-1853-45b7-aee0-e6f6985173c3": dict(name="GCA Spoldi-Stewart 2027", fields=["agriculture","biology","environmental"], conf="medium"),
 "10817936-0089-46de-88c7-f8bca9ab4deb": dict(name="Spencer Educational Foundation 2027", years="junior,senior", fields=["risk_management","finance","business","actuarial"]),
 "ab43d201-d1cc-404e-a97a-89f06bebacf4": dict(name="Elie Wiesel Prize in Ethics 2027", years="junior,senior"),
 "ebe36c6d-d1be-454b-85f8-387e18114430": dict(name="NIST SURF 2027", fields=["stem"], conf="medium"),
 "fce04f79-421c-4f03-a578-390154e81259": dict(name="Boren Scholarship 2027-2028", years="freshman,sophomore,junior", conf="medium"),
 "c10d58c8-1a17-4b37-a624-3d6dd15b00ae": dict(name="NOAA EPP/MSI 2027", years="sophomore", min_gpa=3.2, fields=["stem","social_science"], conf="medium"),
 "2c86718c-e1f7-4122-8f5e-6fe9d5fd3e64": dict(name="AIAA Foundation 2027", years="sophomore,junior,senior", min_gpa=3.3, fields=["engineering","physical_science","computing"], conf="medium"),
 "2fb691fa-9e88-417c-b3f5-dab82afae0d9": dict(name="AMS Senior Named 2027", years="junior", min_gpa=3.25, fields=["physical_science","environmental","mathematics","computing","engineering"], conf="medium"),
 "e6108916-f9a1-4c91-bcb4-56ab53e16928": dict(name="HBCU-Berkeley Environmental Scholars 2027", conf="medium"),
 "b6029892-eb61-4d0e-a570-87573969be62": dict(name="NOAA Hollings", years="sophomore", min_gpa=3.0, fields=["stem","social_science","education"]),
 "2688b54b-fad9-4a65-867c-7dd5185e9a0f": dict(name="GCA Zeller 2027", fields=["biology","agriculture","environmental"]),
 "695cd3dd-6d48-47f0-8080-4b55395ce1fc": dict(name="ACFE Ritchie-Jennings 2027-2028", years="freshman,sophomore,junior", fields=["accounting","business","finance","criminal_justice"]),
 "357b1133-a269-4911-a593-3a3a0a8008e6": dict(name="SME Education Foundation 2027-2028", min_gpa=2.0, fields=["engineering","manufacturing"]),
 "be4e0333-d766-4861-b6e6-8071d592ad61": dict(name="Truman Scholarship 2027", years="junior", nomination=True),
 "e8a6fea2-7fc4-4077-a67e-6930545dd5d5": dict(name="ZNEF Herson (Education)", fields=["education"]),
 "3735ce8c-041c-4091-876e-2d20ff1eba79": dict(name="ZNEF General Undergraduate", conf="medium"),
 "1920889a-4798-47fc-91e3-70d6c1051b74": dict(name="ZNEF Harrison (Counseling)", min_gpa=3.0, fields=["counseling"]),
 "989755d3-5b83-4d83-88e5-b04cab034c08": dict(name="ZNEF HBCU", min_gpa=3.0, conf="medium"),
 "b607181e-64e2-49ba-910a-de36f9d6de50": dict(name="ZNEF Fennell Endowment", min_gpa=2.8, conf="low"),
 "cdab064f-08ba-482f-b8e8-650bd9bf3fbf": dict(name="GCA Summer Environmental Studies 2027", years="freshman,sophomore,junior", fields=["environmental","biology","agriculture"]),
 "a9d5c8ae-c8e8-4d29-acdb-a33c6befd213": dict(name="Udall Undergraduate 2027", years="sophomore,junior", fields=["environmental","public_policy"], nomination=True, conf="medium"),
 "7eaf46c0-f522-4577-b9d1-8776161963bb": dict(name="AICPA Future CPAs 2027-2028", years="sophomore,junior,senior", min_gpa=3.0, fields=["accounting"]),
 "1ff75544-d16c-47c2-8ddf-bc434d9682ab": dict(name="Beinecke Scholarship 2027", years="junior", schools=["morehouse","spelman"], fields=["humanities","arts","social_science","communications"], nomination=True),
 "1058e77e-2cb8-492c-8a91-ac4bc74381ba": dict(name="IABA Scholarship 2027-2028", min_gpa=3.0, fields=["actuarial"], identity=["black"]),
 "76f90173-809a-40b1-93c2-28a0cf3cd2ff": dict(name="Shape Plus Fitness", fields=["health","psychology","biology"]),
}
def q(v): return "null" if v is None else "'" + str(v).replace("'","''") + "'"
def arr(a): return "array[" + ",".join(q(x) for x in a) + "]::text[]" if a else "'{}'::text[]"
if "--sql" in sys.argv:
    out=[]
    for sid,s in T.items():
        out.append(f"update public.eligibility_rules set gender={q(s.get('gender','any'))}, fields={arr(s.get('fields',[]))}, enrollment_level={q(s.get('enrollment','undergrad'))}, identity={arr(s.get('identity',[]))}, requires_nomination={'true' if s.get('nomination') else 'false'}, eligible_schools={arr(s.get('schools',[])).replace('::text[]','::public.school[]')}, min_gpa={s.get('min_gpa') if s.get('min_gpa') is not None else 'min_gpa'}, updated_at=now() where scholarship_id={q(sid)};")
        sets=[]
        if s.get('years'): sets.append(f"allowed_class_years={q(s['years'])}")
        if s.get('min_gpa') is not None: sets.append(f"min_gpa={s['min_gpa']}")
        if s.get('deadline'): sets.append(f"deadline={q(s['deadline'])}")
        if sets: out.append(f"update public.scholarships set {', '.join(sets)}, updated_at=now() where id={q(sid)};")
    print("\n".join(out))
else:
    json.dump({"_meta":{"verified":"2026-12-04","note":"Ground truth for live scholarships; fields use src/lib/eligibility.ts families."},
               "scholarships":[{"id":k,**v} for k,v in T.items()]}, open("tests/fixtures/scholarship-truth.json","w"), indent=2)
    print(len(T))
