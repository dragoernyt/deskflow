# Migreringsfiler

Hver ændring af databasen skrives som en fil her, fx `20261221120000_roller.sql`.
Filerne køres i navneorden: først mod testprojektet (deskflow-test), og først når trinnet er godkendt, mod det rigtige projekt (backbone).
En fil, der er kørt mod det rigtige projekt, ændres aldrig bagefter. Rettelser laves som en ny fil.

Lokal test (kun på udviklermaskinen): `supabase/tests/00_supabase_stub.sql` efterligner Supabase, derefter migreringerne, derefter testfilerne i samme forbindelse, fx `cat supabase/tests/trin1_test.sql supabase/tests/trin1_tillaeg_test.sql | psql …`.
