-- Plain names for the listings our own team adds. These names are shown to everyone.
UPDATE sources SET name = 'Scholarships and fellowships added by our team' WHERE id = 'src_curated_scholarships';
UPDATE sources SET name = 'Uganda public tenders added by our team (PPDA / GPP)' WHERE id = 'src_curated_procurement_ug';
UPDATE sources SET name = 'Employer and NGO jobs added by our team' WHERE id = 'src_curated_jobs';
