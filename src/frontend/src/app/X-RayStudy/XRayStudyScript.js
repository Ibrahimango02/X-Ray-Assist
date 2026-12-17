/*
 * Author: Allison Cook
 * Date Created: February 2024
 * Purpose: Create the post call to the ML model
 */

// Address of the Flask diagnosis server (src/backend/detection-processor/endpoint.py)
const DIAGNOSIS_API_URL =
  process.env.NEXT_PUBLIC_DIAGNOSIS_API_URL || 'http://localhost:5000';

// When "true", the server returns its stored sample response instead of running the model
export const USE_MOCK_DIAGNOSIS =
  process.env.NEXT_PUBLIC_USE_MOCK_DIAGNOSIS === 'true';

/**
 * @description Builds the patient's X-ray folder in Firebase Storage,
 * e.g. patient 8 -> "patient data/p008"
 * @param {*} patientId
 * @returns {string}
 */
export function patientXrayDir(patientId) {
  return 'patient data/p' + String(patientId).padStart(3, '0');
}

/**
 * @description api call to model
 * @param {*} patientId
 * @returns the diagnosis response; throws an Error with the server's message on failure
 */
export async function conductStudy(patientId) {
  let patient_text = patientXrayDir(patientId);
  if (USE_MOCK_DIAGNOSIS) {
    // tells the server to send a mock response without running the model
    patient_text = patient_text + 'mock';
  }

  //send the patient location in database
  const user_body = JSON.stringify({ patient_dir: patient_text });
  const headers = {
    'Content-Type': 'application/json',
  };

  let res;
  try {
    res = await fetch(DIAGNOSIS_API_URL + '/get-diagnosis', {
      method: 'POST',
      headers: headers,
      body: user_body,
    });
  } catch (err) {
    throw new Error(
      'Could not reach the diagnosis server at ' + DIAGNOSIS_API_URL
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    if (res.status === 404) {
      throw new Error('No X-ray files found in "' + patient_text + '"');
    }
    throw new Error(data.error || 'Diagnosis failed (HTTP ' + res.status + ')');
  }
  return data;
}
