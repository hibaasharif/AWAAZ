"""Runs before any test module imports the app: tests never load the real models."""
import os

os.environ["AI_ENGINE"] = "mock"
os.environ["AI_SERVICE_TOKEN"] = "test-token"
