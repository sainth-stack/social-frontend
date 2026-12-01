from app.social.ai.creative import CreativeSpec
from app.social.ai.pipeline.nodes.brief_analyzer import brief_analyzer_node


def test_brief_analyzer_honors_concept_override_subject():
    subject = (
        "Two professionals collaborating at a modern office table, one pointing at an open laptop "
        "while the other reviews printed documents"
    )
    state = {
        "topic": subject,
        "policy_brand": {"brand_name": "EarnedVoice", "industry": "SaaS"},
        "spec": CreativeSpec(
            concept_override={
                "conceptType": "people",
                "subject": subject,
                "setting": "modern office",
                "medium": "documentary photography",
                "composition": "",
                "lighting": "natural window light",
                "palette": "",
                "mood": "inviting",
                "avoid": [],
            }
        ),
    }
    result = brief_analyzer_node(state)
    assert result["allow_people"] is True
    assert "professionals collaborating" in result["clean_topic"]