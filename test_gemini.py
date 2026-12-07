def main():
    from src.llm import model

    print("Gemini loaded successfully")

    response = model.generate_content("What is Generative AI?")

    print("Response received")
    print(response.text)


if __name__ == "__main__":
    main()
